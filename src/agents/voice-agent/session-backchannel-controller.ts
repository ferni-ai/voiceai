/**
 * Regular LLM backchannel controller for voice agent sessions.
 *
 * Manages adaptive echo-grace checks, randomized cooldowns, LLM backchannel
 * dispatch, RL dynamics experience recording, and reaction tracking.
 *
 * @module voice-agent/session-backchannel-controller
 */

import type { voice } from '@livekit/agents';
import { getSessionFlags } from '../../config/voice-humanization-flags.js';
import {
  BACKCHANNEL_MIN_INTERVAL_MS,
  BACKCHANNEL_REACTION_WINDOW_MS,
  BACKCHANNEL_TIMEOUT_MS,
  BACKCHANNEL_TRIGGER_MS,
  SILENCE_FOR_BACKCHANNEL_MS,
} from '../../config/timeouts.js';
import type { getActiveListeningEngine } from '../../conversation/active-listening/index.js';
import type { ConversationManager } from '../../services/conversation-manager.js';
import { diag } from '../../services/diagnostic-logger.js';
import { fireAndForget } from '../../utils/safe-fire-and-forget.js';
import { trackBackchannelEvent } from '../integrations/speech-metrics-integration.js';
import {
  computeReward,
  recordExperience,
  type DynamicsAction,
  type DynamicsState,
} from '../shared/performance/dynamics-learner.js';
import { safeGenerateReply } from '../shared/safe-generate-reply.js';
import type { UserData } from '../shared/types.js';
import { createLiveBackchannelController } from './session-live-backchannel.js';

interface BackchannelGeneratorResult {
  shouldTrigger: boolean;
  instructions: string;
  skipReason?: string;
}

export interface BackchannelControllerDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session: voice.AgentSession<any>;
  sessionId: string;
  personaId: string;
  conversationManager: ConversationManager;
  userData: UserData;
  activeListening: ReturnType<typeof getActiveListeningEngine>;
  getRecentEmotionalTone: () => string | undefined;
  getEchoGracePeriod: (lastUtteranceDurationMs?: number) => number;
  generateBackchannelInstructions: (
    sessionId: string,
    opts: {
      recentUserSpeech: string;
      emotionalTone: 'heavy' | 'excited' | 'neutral';
      type: 'empathy' | 'acknowledgment';
      turnNumber: number;
      speakingDurationMs: number;
      personaId: string;
    }
  ) => BackchannelGeneratorResult;
  onDebugError: (error: unknown, message: string) => void;
}

export interface BackchannelController {
  onUserStartedSpeaking: () => void;
  onUserStoppedSpeaking: () => void;
  onUserAway: () => void;
  getLastBackchannelAt: () => number;
  markBackchannelNow: () => void;
  clear: () => void;
}

function recordBackchannelDynamics(sessionId: string, userData: UserData): void {
  fireAndForget(async () => {
    const ve = userData.voiceEmotion;
    const state: DynamicsState = {
      audioFeatures: {
        energyMean: typeof ve?.arousal === 'number' ? ve.arousal : 0.5,
        energySlope: 0,
        pitchMean: 200,
        pitchSlope: 0,
        pauseDurationMs:
          typeof userData.currentSilenceDurationMs === 'number'
            ? userData.currentSilenceDurationMs
            : 0,
        speakingRate: 3.0,
      },
      partialTranscript: userData.lastUserMessage ?? '',
      context: {
        turnNumber: userData.turnCount ?? 0,
        topicCategory: 'general',
        emotionPrimary: userData.voiceEmotion?.primary ?? 'neutral',
        sessionDurationMs: Date.now() - (userData.services?.sessionStartTime ?? Date.now()),
      },
    };
    const action: DynamicsAction = { type: 'backchannel', delayMs: 0, phrase: 'auto' };
    const reward = computeReward({
      userContinuedSpeaking: true,
      positiveBiomarkers: (userData.voiceEmotion?.confidence ?? 0) > 0.5,
      userInterrupted: false,
      engagementScore: 0.7,
    });
    recordExperience(sessionId, state, action, reward);
  }, 'dynamics-learner-backchannel');
}

function executeBackchannelAttempt(
  deps: BackchannelControllerDeps,
  enableLLMBackchannels: boolean,
  lastBackchannelAt: number
): number | null {
  const {
    session,
    sessionId,
    personaId,
    conversationManager,
    userData,
    getRecentEmotionalTone,
    getEchoGracePeriod,
    generateBackchannelInstructions,
  } = deps;

  if (conversationManager.isAgentSpeaking()) return null;

  const lastAgentSpeechEnd = userData.lastAgentSpeechEndTime ?? 0;
  const lastUtteranceDuration = userData.lastAgentUtteranceDurationMs;
  const timeSinceAgentStopped = Date.now() - lastAgentSpeechEnd;
  const echoGracePeriod = getEchoGracePeriod(lastUtteranceDuration);
  if (timeSinceAgentStopped < echoGracePeriod) {
    diag.state('🔇 Backchannel suppressed (adaptive echo prevention)', {
      timeSinceAgentStopped,
      threshold: echoGracePeriod,
      lastUtteranceDuration,
    });
    return null;
  }

  const randomizedInterval = BACKCHANNEL_MIN_INTERVAL_MS * (0.7 + Math.random() * 0.6);
  const timeSinceLastBackchannel = Date.now() - lastBackchannelAt;
  if (timeSinceLastBackchannel < randomizedInterval) {
    diag.state('🔇 [BACKCHANNEL] Cooldown active', {
      waitedSec: Math.round(timeSinceLastBackchannel / 1000),
      needSec: Math.round(randomizedInterval / 1000),
      randomized: true,
    });
    return null;
  }

  if (!enableLLMBackchannels) return null;

  const recentTone = getRecentEmotionalTone();
  const backchannelType = recentTone === 'heavy' ? 'empathy' : 'acknowledgment';
  const recentTranscripts = userData.recentTranscripts ?? [];
  const lastTranscript = recentTranscripts[recentTranscripts.length - 1] ?? '';

  const result = generateBackchannelInstructions(sessionId, {
    recentUserSpeech: lastTranscript,
    emotionalTone:
      recentTone === 'heavy' ? 'heavy' : recentTone === 'light' ? 'excited' : 'neutral',
    type: backchannelType,
    turnNumber: userData.turnCount ?? 0,
    speakingDurationMs: userData.currentSpeechDurationMs ?? 0,
    personaId,
  });

  if (!result.shouldTrigger) {
    diag.state('🔇 [BACKCHANNEL] Skipped', { reason: result.skipReason });
    return null;
  }

  void safeGenerateReply(session, {
    instructions: result.instructions,
    allowInterruptions: true,
    waitForPlayout: false,
    context: 'backchannel',
    sessionId,
    timeoutMs: BACKCHANNEL_TIMEOUT_MS,
    bypassCircuitBreaker: true,
    priority: 'low',
  }).catch(() => undefined);

  const backchannelFiredAt = Date.now();
  const pauseDuration = backchannelFiredAt - lastBackchannelAt;

  trackBackchannelEvent(sessionId, {
    pauseDurationMs: pauseDuration,
    wasTimely: true,
    category: backchannelType === 'empathy' ? 'empathy' : 'acknowledgment',
    userEmotion: recentTone === 'heavy' ? 'worried' : 'neutral',
    mode: 'llm',
  });

  recordBackchannelDynamics(sessionId, userData);

  diag.state('🎯 [BACKCHANNEL] FIRED', {
    type: backchannelType,
    persona: personaId,
    turnNumber: userData.turnCount,
    intervalSec: Math.round(pauseDuration / 1000),
    nextMinSec: Math.round(BACKCHANNEL_MIN_INTERVAL_MS / 1000),
  });

  return backchannelFiredAt;
}

/** Create a per-session regular + live breath-pause backchannel controller. */
export function createBackchannelController(
  deps: BackchannelControllerDeps
): BackchannelController {
  const { sessionId, personaId, conversationManager, userData, activeListening } = deps;
  const voiceFlags = getSessionFlags(sessionId);
  const enableLLMBackchannels = voiceFlags.enableLLMBackchannels ?? true;

  const liveBackchannel = createLiveBackchannelController({
    sessionId,
    personaId,
    conversationManager,
    userData,
    getRecentEmotionalTone: deps.getRecentEmotionalTone,
    getEchoGracePeriod: deps.getEchoGracePeriod,
    onDebugError: deps.onDebugError,
  });

  let backchannelTimer: ReturnType<typeof setTimeout> | null = null;
  let lastBackchannelAt = 0;
  let pendingBackchannelReaction = false;

  const onUserStartedSpeaking = () => {
    if (
      pendingBackchannelReaction &&
      Date.now() - lastBackchannelAt < BACKCHANNEL_REACTION_WINDOW_MS
    ) {
      activeListening.recordBackchannelReaction(true);
      pendingBackchannelReaction = false;
    }

    if ((userData.turnCount || 0) >= 3) {
      backchannelTimer = setTimeout(() => {
        try {
          const firedAt = executeBackchannelAttempt(deps, enableLLMBackchannels, lastBackchannelAt);
          if (firedAt !== null) {
            lastBackchannelAt = firedAt;
            pendingBackchannelReaction = true;
          }
        } catch (err) {
          deps.onDebugError(err, 'Backchannel attempt failed (non-critical)');
        }
      }, BACKCHANNEL_TRIGGER_MS);
    }

    liveBackchannel.startPolling();
  };

  const onUserStoppedSpeaking = () => {
    if (backchannelTimer) {
      clearTimeout(backchannelTimer);
      backchannelTimer = null;
    }
  };

  const onUserAway = () => {
    if (pendingBackchannelReaction && Date.now() - lastBackchannelAt > SILENCE_FOR_BACKCHANNEL_MS) {
      activeListening.recordBackchannelReaction(false);
      pendingBackchannelReaction = false;
    }
  };

  const clear = () => {
    if (backchannelTimer) {
      clearTimeout(backchannelTimer);
      backchannelTimer = null;
    }
    liveBackchannel.clear();
  };

  return {
    onUserStartedSpeaking,
    onUserStoppedSpeaking,
    onUserAway,
    getLastBackchannelAt: () => lastBackchannelAt,
    markBackchannelNow: () => {
      lastBackchannelAt = Date.now();
    },
    clear,
  };
}

/**
 * Voice Agent Session State Handler
 *
 * Orchestrates AgentStateChanged and UserStateChanged events across modular
 * controllers for idle timeout, backchanneling, early dead-air acknowledgment,
 * away-silence analysis, and music/game audio ducking.
 *
 * @module voice-agent/session-state-handler
 */

import { log, voice } from '@livekit/agents';
import { getDJController } from '../../audio/index.js';
import { checkForAccentChange } from '../../services/session/index.js';
import {
  notifyAgentSpeakingEnd,
  notifyAgentSpeakingStart,
  notifyUserSpeakingEnd,
  notifyUserSpeakingStart,
} from './music-handler.js';
import { getActiveListeningEngine } from '../../conversation/active-listening/index.js';
import { recordSilence } from '../../intelligence/index.js';
import {
  playAmbientMusicDuringSilence,
  stopAmbientMusic,
  type SilenceContext,
} from '../../personas/index.js';
import { promptMode } from '../personas/prompt-loader.js';
import type { PersonaConfig } from '../../personas/types.js';
import {
  recordBargeInAgentStopped,
  recordBargeInDetected,
} from '../../services/analytics/call-quality-monitor.js';
import type { ConversationManager } from '../../services/conversation-manager.js';
import { diag } from '../../services/diagnostic-logger.js';
import { registerAgentReplyRecorder, type AgentReplyContext } from './agent-reply-recorder.js';
import { createEmptyResponseWatchdog, onToolCallRequested } from './empty-response-watchdog.js';
import { getStateMetrics } from '../../speech/coordination/sanitizer-integration.js';
import { wrapSpeechWithInterruptAwareness } from '../../speech/index.js';
import { generateBackchannelInstructions } from '../../speech/llm-backchannel.js';
import {
  trackResponseLatency,
  validateTurnPrediction,
} from '../integrations/speech-metrics-integration.js';
import {
  EMPTY_RESPONSE_TOOL_HOLD_MS,
  EMPTY_RESPONSE_WATCHDOG_MS,
  MIN_SPEECH_DURATION_MS,
  DEFAULT_UTTERANCE_DURATION_MS,
  FEEDBACK_PROMPT_DELAY_MS,
} from '../../config/timeouts.js';
import { SILENCE_THRESHOLDS } from '../shared/constants.js';
import {
  clearPendingLowPriorityResponse,
  hasActiveResponsePending,
} from '../shared/generate-reply-gateway.js';
import { safeGenerateReply } from '../shared/safe-generate-reply.js';
import {
  canTriggerProactive,
  onAgentStateChanged,
  onGenerationComplete,
  onGenerationStarted,
  onUserSpeaking,
} from '../shared/response-orchestrator.js';
import type { UserData } from '../shared/types.js';
import { coordinatedSay, getSpeechCoordinator } from '../../speech/coordination/index.js';
import { fireAndForget } from '../../utils/safe-fire-and-forget.js';
import { feedbackTriggerEngine } from '../feedback/index.js';
import { getContinuousProsodyStream } from '../../intelligence/context-builders/continuous-prosody.js';
import { silenceResponseInstructions } from './character-silence.js';
import { silenceResponseBlocked } from './silence-response-blockers.js';
import { quietPresenceFor } from './quiet-presence.js';
import { createPresenceCap, type RoomLike } from './presence-check.js';
import { clearReplyAudioPlan } from '../../speech/reply-audio-plan.js';
import { createIdleTimeoutController } from './session-idle-timeout.js';
import {
  duckGameMusicOnUserSpeak,
  duckMusicForAgentSpeech,
  unduckGameMusicOnUserFinish,
  unduckMusicAfterAgentSpeech,
} from './session-music-ducking.js';
import { createBackchannelController } from './session-backchannel-controller.js';
import { createEarlyAckController } from './session-early-ack.js';
import { runAwaySilenceAnalysis } from './session-silence-analyzer.js';

export interface SessionStateContext {
  /** Voice session instance */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session: voice.AgentSession<any>;
  /** Current persona config */
  sessionPersona: PersonaConfig;
  /** Conversation manager for checking agent speaking state */
  conversationManager: ConversationManager;
  /** User data object (mutated by handlers) */
  userData: UserData;
  /** Session ID for logging and metrics */
  sessionId: string;
  /** Callback to disconnect the room due to idle timeout. */
  onIdleTimeout?: () => void;
  /** LiveKit room instance for checking participant presence. */
  room?: RoomLike;
  /** Session services, for recording committed agent replies as turns */
  services?: AgentReplyContext['services'];
}

export interface SessionStateResult {
  /** The silence context (shared with transcript handler) */
  silenceContext: SilenceContext;
  /** Cleanup function to clear timers */
  clearTimers: () => void;
}

const getLogger = () => log();

/**
 * Set up session state change handlers (AgentStateChanged, UserStateChanged).
 */
export function setupSessionStateHandlers(ctx: SessionStateContext): SessionStateResult {
  const characterSilence = promptMode() === 'character';
  const turnKeeperOn = process.env.TURN_KEEPER !== 'off';
  const { session, sessionPersona, conversationManager, userData, sessionId, onIdleTimeout, room } =
    ctx;

  const onDebugError = (error: unknown, message: string) => {
    getLogger().debug({ error }, message);
  };

  const sayWithInterruptAwareness = async (
    text: string,
    options?: { allowInterruptions?: boolean }
  ): Promise<void> => {
    const { stayQuiet } = await import('../shared/call-farewell.js');
    if (stayQuiet(sessionId)) {
      diag.state('🚪 Skipping speech - session is closing or goodbyes said');
      return;
    }

    const wrapped = wrapSpeechWithInterruptAwareness(text, {
      wasInterrupted: userData.wasInterrupted,
      interruptType: userData.interruptType,
      personaId: sessionPersona.id,
      sessionId,
    });

    coordinatedSay(sessionId, wrapped.text, options);

    if (wrapped.recoveryApplied) {
      userData.wasInterrupted = false;
      userData.interruptType = undefined;
      diag.state('🎭 Interrupt recovery applied to speech');
    }
  };

  let userFinishedSpeakingAt = 0;
  let userLastSpokeAt = Date.now();
  let silenceResponseCount = 0;
  let lastSilenceResponseAt = 0;
  let feedbackPromptTimer: ReturnType<typeof setTimeout> | null = null;
  let lastUserMessageForRecovery: string | null = null;

  const quiet = quietPresenceFor(ctx, () => userLastSpokeAt);
  const presenceCap = createPresenceCap(session, room);
  const activeListening = getActiveListeningEngine();
  const coordinator = getSpeechCoordinator();

  const silenceContext: SilenceContext = {
    silenceDurationSeconds: 0,
    turnCount: 0,
    topicsDiscussed: [],
    recentEmotionalTone: 'neutral',
    userName: userData.name,
    memorableMoments: [],
    isGameActive: false,
    activeGameType: undefined,
    isMusicPlaying: false,
  };

  const idleTimeout = createIdleTimeoutController({
    sessionId,
    onIdleTimeout,
    takeQuietCheck: () => quiet?.takeCheck() !== false,
    onDebugError,
  });
  session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (event) => {
    if (event.isFinal) idleTimeout.onTranscript(event.transcript);
  });

  const backchannels = createBackchannelController({
    session,
    sessionId,
    personaId: sessionPersona.id,
    conversationManager,
    userData,
    activeListening,
    getRecentEmotionalTone: () => silenceContext.recentEmotionalTone,
    getEchoGracePeriod: (lastUtteranceDurationMs) =>
      coordinator.getEchoWindow(lastUtteranceDurationMs),
    generateBackchannelInstructions,
    onDebugError,
  });

  const earlyAck = createEarlyAckController({
    session,
    sessionId,
    personaId: sessionPersona.id,
    conversationManager,
    userData,
    turnKeeperOn,
    getActiveToolState: getStateMetrics,
  });

  const emptyResponseWatchdog = createEmptyResponseWatchdog({
    timeoutMs: EMPTY_RESPONSE_WATCHDOG_MS,
    toolHoldMs: EMPTY_RESPONSE_TOOL_HOLD_MS,
    onTimeout: () => void onEmptyResponse(),
  });
  const stopToolCallWatch = onToolCallRequested(session, () =>
    emptyResponseWatchdog.toolsStarted()
  );
  session.on(voice.AgentSessionEventTypes.FunctionToolsExecuted, () =>
    emptyResponseWatchdog.toolsExecuted()
  );

  async function onEmptyResponse(): Promise<void> {
    const { isSessionClosing } = await import('../shared/session-closing-tracker.js');
    if (isSessionClosing(sessionId) || conversationManager.isAgentSpeaking()) {
      return;
    }

    if (hasActiveResponsePending(sessionId) || !canTriggerProactive(sessionId)) {
      diag.state('🚨 [EMPTY_RESPONSE_WATCHDOG] Skipped - SDK/gateway handling response');
      return;
    }

    try {
      const djController = getDJController();
      if (djController.isMusicActive()) {
        diag.state('🚨 [EMPTY_RESPONSE_WATCHDOG] Skipped - music is playing');
        return;
      }
    } catch {
      // DJ Controller not initialized - continue with recovery
    }

    diag.state(
      `🚨 [EMPTY_RESPONSE_WATCHDOG] No agent response after ${Date.now() - userFinishedSpeakingAt}ms - triggering recovery`,
      {
        lastUserMessageLen: lastUserMessageForRecovery?.length,
        userFinishedAt: userFinishedSpeakingAt,
      }
    );
    diag.state('🚨 [EMPTY_RESPONSE_WATCHDOG] Awaiting silence handler for recovery');
  }

  const prosodyStream = getContinuousProsodyStream();
  const onProsody = (): void => undefined;
  prosodyStream.start(onProsody);

  const NOISE_FILTER_DISABLED = process.env.DISABLE_NOISE_FILTER === 'true';
  const minSpeechDurationMs = NOISE_FILTER_DISABLED ? 0 : MIN_SPEECH_DURATION_MS;
  if (NOISE_FILTER_DISABLED) {
    diag.state('⚠️ NOISE FILTER DISABLED via DISABLE_NOISE_FILTER=true');
  }

  session.on(voice.AgentSessionEventTypes.SpeechCreated, (event) => {
    if (!event.userInitiated) {
      onGenerationStarted(sessionId, 'sdk-auto-response');
      diag.state('📡 [SPEECH] SDK auto-response detected - orchestrator tracking');
    }
  });

  registerAgentReplyRecorder(session, { sessionId, services: ctx.services, userData });

  session.on(voice.AgentSessionEventTypes.AgentStateChanged, (event) => {
    onAgentStateChanged(
      sessionId,
      event.newState as 'speaking' | 'listening' | 'thinking' | 'initializing'
    );

    if (event.newState === 'speaking') {
      conversationManager.handleAgentStartedSpeaking('');
      feedbackTriggerEngine.onAgentStartSpeaking(sessionId);
      userData.lastAgentSpeechStartTime = Date.now();
      emptyResponseWatchdog.reset();
      lastUserMessageForRecovery = null;

      if (userFinishedSpeakingAt > 0) {
        trackResponseLatency(sessionId, Date.now() - userFinishedSpeakingAt);
        userFinishedSpeakingAt = 0;
      }

      void checkForAccentChange(sessionId).catch((accentErr: unknown) => {
        diag.warn('Mid-session accent check failed', { error: String(accentErr) });
      });

      notifyAgentSpeakingStart();
      diag.state('Agent speaking - DJ Controller notified');
      duckMusicForAgentSpeech(sessionId, onDebugError);
    }

    if (event.oldState === 'speaking' && event.newState !== 'speaking') {
      quiet?.onAgentDone();
      const speechEndTime = Date.now();
      const utteranceDuration = userData.lastAgentSpeechStartTime
        ? speechEndTime - userData.lastAgentSpeechStartTime
        : undefined;

      userData.lastAgentSpeechEndTime = speechEndTime;
      userData.lastAgentUtteranceDurationMs = utteranceDuration;
      recordBargeInAgentStopped(sessionId, speechEndTime);

      coordinator.onSpeechEnded(
        userData.wasInterrupted ?? false,
        utteranceDuration ?? DEFAULT_UTTERANCE_DURATION_MS
      );

      conversationManager.handleAgentFinishedSpeaking(0);

      const lastAgentMessage = (userData.recentTranscripts ?? []).slice(-1)[0] ?? '';
      feedbackTriggerEngine.onAgentFinishedSpeaking(sessionId, lastAgentMessage);

      if (feedbackPromptTimer) {
        clearTimeout(feedbackPromptTimer);
        feedbackPromptTimer = null;
      }

      feedbackPromptTimer = setTimeout(() => {
        void (async () => {
          if (!conversationManager.isAgentSpeaking() && userData.userId) {
            const pauseDurationMs = Date.now() - (userData.lastAgentSpeechEndTime ?? Date.now());
            const { getFrontendPublisher } = await import('../realtime/frontend-publisher.js');
            const publisher = getFrontendPublisher(sessionId);

            await feedbackTriggerEngine.checkAndTrigger(
              sessionId,
              userData.userId,
              sessionPersona.id,
              pauseDurationMs,
              async (type, payload) => {
                await publisher.sendData(type, payload);
              }
            );
          }
          feedbackPromptTimer = null;
        })();
      }, FEEDBACK_PROMPT_DELAY_MS);

      notifyAgentSpeakingEnd();
      diag.state('Agent stopped - DJ Controller notified');
      unduckMusicAfterAgentSpeech(sessionId, onDebugError);
    }
  });

  const recordVoicePrintApplied = (emotion: string, confidence: number) => {
    fireAndForget(async () => {
      const { humanizationAnalytics } =
        await import('../../conversation/humanization/analytics.js');
      humanizationAnalytics.recordApplied(sessionId, 'voice_print_detection', {
        emotion,
        confidence,
      });
    }, 'humanization-analytics-voice-print');
  };

  session.on(voice.AgentSessionEventTypes.UserStateChanged, (event) => {
    if (event.newState === 'speaking') {
      onUserSpeaking(sessionId);

      if (conversationManager.isAgentSpeaking()) {
        userData.wasInterrupted = true;
        userData.interruptType = 'soft';
        clearReplyAudioPlan(sessionId);
        const interruptLatencyMs = userData.lastAgentSpeechStartTime
          ? Date.now() - userData.lastAgentSpeechStartTime
          : undefined;
        recordBargeInDetected(sessionId);
        diag.state('🎭 User interrupted agent - VAD-triggered', { interruptLatencyMs });
      }

      const { userId } = userData;
      if (userId && userData.lastSilenceAnalysis) {
        try {
          recordSilence(userId, userData.lastSilenceAnalysis, 'self');
          diag.state('🤫 Silence recorded', {
            type: userData.lastSilenceAnalysis.type,
            howBroken: 'self',
          });
        } catch (recordErr) {
          onDebugError(recordErr, 'Failed to record silence');
        }
        userData.lastSilenceAnalysis = undefined;
      }

      userLastSpokeAt = Date.now();
      userData.userSpeakingStartTime = userLastSpokeAt;
      validateTurnPrediction(sessionId, 'user_continued');

      silenceResponseCount = 0;
      lastSilenceResponseAt = 0;
      presenceCap.callerSpoke();
      idleTimeout.onSpeaking();
      earlyAck.cancel();
      emptyResponseWatchdog.cancel();
      lastUserMessageForRecovery = null;
      clearPendingLowPriorityResponse(sessionId);

      if (feedbackPromptTimer) {
        clearTimeout(feedbackPromptTimer);
        feedbackPromptTimer = null;
      }
      const recentUserTranscripts = userData.recentTranscripts ?? [];
      feedbackTriggerEngine.onUserMessage(
        sessionId,
        recentUserTranscripts[recentUserTranscripts.length - 1] ?? ''
      );

      stopAmbientMusic();
      conversationManager.handleUserStartedSpeaking();
      notifyUserSpeakingStart();
      diag.state('User speaking - DJ Controller notified');
      duckGameMusicOnUserSpeak();
      backchannels.onUserStartedSpeaking();
    } else if (event.newState === 'listening') {
      backchannels.onUserStoppedSpeaking();
      validateTurnPrediction(sessionId, 'user_finished');

      userFinishedSpeakingAt = Date.now();
      const speechDurationMs = userData.userSpeakingStartTime
        ? userFinishedSpeakingAt - userData.userSpeakingStartTime
        : 0;
      userData.lastSpeechDurationMs = speechDurationMs;

      if (speechDurationMs > 0 && speechDurationMs < minSpeechDurationMs) {
        diag.state('🚫 [NOISE FILTER] Rejecting short speech (likely click/noise)', {
          durationMs: speechDurationMs,
          thresholdMs: minSpeechDurationMs,
        });
        try {
          session.interrupt();
          diag.debug('🛑 [NOISE FILTER] Interrupted SDK auto-response for noise');
        } catch {
          diag.debug('🛑 [NOISE FILTER] Interrupt attempt (SDK may not have started response)');
        }
        onGenerationComplete(sessionId);
        diag.debug('🛑 [NOISE FILTER] Cleared orchestrator state after interrupt');
        userData.userSpeakingStartTime = undefined;
        return;
      }

      if (userData.userSpeakingStartTime) {
        conversationManager.handleUserFinishedSpeaking(speechDurationMs);
      }

      notifyUserSpeakingEnd();
      diag.state('User stopped - DJ Controller notified');

      const recentTranscripts = userData.recentTranscripts ?? [];
      lastUserMessageForRecovery =
        recentTranscripts[recentTranscripts.length - 1] || userData.lastUserMessage || null;
      emptyResponseWatchdog.arm();
      earlyAck.schedule();
      unduckGameMusicOnUserFinish();
    }

    if (event.newState === 'away') {
      const silenceDurationMs = Date.now() - userLastSpokeAt;
      const silenceDurationSec = silenceDurationMs / 1000;

      idleTimeout.start();
      backchannels.onUserAway();

      const spokeMediumBackchannel = runAwaySilenceAnalysis({
        sessionId,
        personaId: sessionPersona.id,
        silenceDurationMs,
        silenceDurationSec,
        silenceResponseCount,
        lastBackchannelAt: backchannels.getLastBackchannelAt(),
        userData,
        silenceContext,
        conversationManager,
        activeListening,
        sayWithInterruptAwareness,
        recordVoicePrintApplied,
        onDebugError,
      });
      if (spokeMediumBackchannel) {
        backchannels.markBackchannelNow();
      }

      const intervals = SILENCE_THRESHOLDS.intervals.map((base) =>
        Math.round(base * (0.8 + Math.random() * 0.4))
      );
      const targetInterval = intervals[silenceResponseCount];

      const blocked =
        quiet?.onQuiet() === true ||
        silenceResponseBlocked(sessionId, room, silenceDurationSec, userData) ||
        presenceCap.held();

      if (
        !blocked &&
        targetInterval &&
        silenceDurationSec >= targetInterval &&
        Date.now() - lastSilenceResponseAt > SILENCE_THRESHOLDS.MIN_RESPONSE_INTERVAL &&
        (!characterSilence || silenceResponseCount === 0) &&
        quiet?.takeCheck() !== false
      ) {
        userData.userWentSilent = true;
        silenceContext.silenceDurationSeconds = silenceDurationSec;
        silenceContext.turnCount = userData.turnCount || 0;
        silenceContext.userName = userData.name;
        silenceContext.silenceResponseCount = silenceResponseCount;

        if (userData.recentTopics && userData.recentTopics.length > 0) {
          silenceContext.topicsDiscussed = [...userData.recentTopics];
        } else if (userData.lastTopic) {
          if (!silenceContext.topicsDiscussed.includes(userData.lastTopic)) {
            silenceContext.topicsDiscussed = [
              userData.lastTopic,
              ...silenceContext.topicsDiscussed.slice(0, 9),
            ];
          }
        }
        if (userData.lastTopic) {
          silenceContext.wasDiscussingTopic = userData.lastTopic;
        }

        try {
          silenceContext.isMusicPlaying = getDJController().isMusicActive();
        } catch {
          silenceContext.isMusicPlaying = false;
        }

        const silenceInstructions = presenceCap.cap(
          silenceResponseInstructions(sessionPersona, silenceContext, characterSilence)
        );

        diag.state('🤫 [SILENCE] LLM response triggered', {
          type: silenceInstructions.type,
          silenceSec: Math.round(silenceDurationSec),
          responseNum: silenceResponseCount + 1,
          persona: sessionPersona.id,
          isMusicPlaying: silenceContext.isMusicPlaying,
        });

        fireAndForget(async () => {
          if (silenceInstructions.instructions) {
            const result = await safeGenerateReply(session, {
              instructions: silenceInstructions.instructions,
              allowInterruptions: silenceInstructions.allowInterruptions,
              fallbackMessage: silenceContext.isMusicPlaying
                ? undefined
                : silenceInstructions.fallback,
              context: `silence-${silenceInstructions.type}`,
              sessionId,
              timeoutMs: 10_000,
              priority: 'low',
              waitForPlayout: false,
            });

            if (result.success && !result.noSpeechProduced) {
              diag.state('LLM silence response complete', { type: silenceInstructions.type });
            } else if (result.noSpeechProduced) {
              diag.state('LLM silence produced no speech, used fallback', {
                type: silenceInstructions.type,
                fallbackUsed: result.usedFallback,
              });
            } else if (result.usedFallback) {
              diag.state('LLM silence used fallback', {
                type: silenceInstructions.type,
                error: result.error,
              });
            }
          } else if (silenceInstructions.fallback && !silenceContext.isMusicPlaying) {
            void sayWithInterruptAwareness(silenceInstructions.fallback, {
              allowInterruptions: true,
            });
          }

          if (silenceInstructions.type === 'music_offering') {
            setTimeout(() => {
              fireAndForget(async () => {
                const musicStarted = await playAmbientMusicDuringSilence();
                if (musicStarted) {
                  diag.state('Started ambient music during silence');
                }
              }, 'play-ambient-music-during-silence');
            }, 3000);
          }
        }, 'llm-driven-silence-response');

        silenceResponseCount++;
        lastSilenceResponseAt = Date.now();
      }
    }
  });

  const clearTimers = () => {
    quiet?.cancel();
    backchannels.clear();
    earlyAck.cancel();
    if (feedbackPromptTimer) {
      clearTimeout(feedbackPromptTimer);
      feedbackPromptTimer = null;
    }
    feedbackTriggerEngine.clearState(sessionId);
    idleTimeout.stop();
    presenceCap.stop();
    emptyResponseWatchdog.reset();
    stopToolCallWatch();
    lastUserMessageForRecovery = null;
    prosodyStream.stop(onProsody);
  };

  return { silenceContext, clearTimers };
}

export default setupSessionStateHandlers;

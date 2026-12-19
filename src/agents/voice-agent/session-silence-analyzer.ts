/**
 * Away-state silence analysis and medium-silence backchannel/insight delivery.
 *
 * Runs deep-understanding silence classification, dispatches `silence_analyzed`
 * avatar signals, invokes the BTH Silence Interpreter, and delivers medium
 * silence backchannels and pending voice-print insights.
 *
 * @module voice-agent/session-silence-analyzer
 */

import { SILENCE_HANDLER_MIN_MS } from '../../config/timeouts.js';
import type { getActiveListeningEngine } from '../../conversation/active-listening/index.js';
import { analyzeSilence } from '../../intelligence/index.js';
import type { ConversationManager } from '../../services/conversation-manager.js';
import { diag } from '../../services/diagnostic-logger.js';
import { fireAndForget } from '../../utils/safe-fire-and-forget.js';
import { processSilenceWithInterpreter } from '../integrations/better-than-human-integration.js';
import type { UserData } from '../shared/types.js';

const MEDIUM_SILENCE_THRESHOLD_SEC = 4;
const MEDIUM_SILENCE_COOLDOWN_MS = 12000;

export interface AwaySilenceAnalysisInput {
  sessionId: string;
  personaId: string;
  silenceDurationMs: number;
  silenceDurationSec: number;
  silenceResponseCount: number;
  lastBackchannelAt: number;
  userData: UserData;
  silenceContext: {
    lastUserMessage?: string;
    memorableMoments?: string[];
    topicsDiscussed: string[];
    recentEmotionalTone?: string;
  };
  conversationManager: ConversationManager;
  activeListening: ReturnType<typeof getActiveListeningEngine>;
  sayWithInterruptAwareness: (
    text: string,
    options?: { allowInterruptions?: boolean }
  ) => Promise<void>;
  recordVoicePrintApplied: (emotion: string, confidence: number) => void;
  onDebugError: (error: unknown, message: string) => void;
}

function analyzeMeaningfulSilence(input: AwaySilenceAnalysisInput): void {
  const { sessionId, personaId, silenceDurationMs, userData, silenceContext, onDebugError } = input;
  const { userId } = userData;
  if (!userId || silenceDurationMs < SILENCE_HANDLER_MIN_MS) return;

  try {
    const silenceAnalysis = analyzeSilence(
      silenceDurationMs,
      silenceContext.lastUserMessage || '',
      userData.lastEmotionAnalysis?.primary || 'neutral',
      userData.lastEmotionAnalysis?.intensity || 0.5,
      silenceContext.memorableMoments || [],
      (silenceContext.lastUserMessage || '').includes('?')
    );

    userData.lastSilenceAnalysis = silenceAnalysis;

    diag.state('🤫 Silence analyzed', {
      type: silenceAnalysis.type,
      duration: silenceDurationMs,
      confidence: silenceAnalysis.confidence,
      suggestedResponse: silenceAnalysis.suggestedResponse,
    });

    fireAndForget(async () => {
      const { getFrontendPublisher } = await import('../realtime/frontend-publisher.js');
      const publisher = getFrontendPublisher(sessionId);
      await publisher.sendData('humanization_signal', {
        signalType: 'silence_analyzed',
        silenceType: silenceAnalysis.type,
        silenceDurationMs,
        confidence: silenceAnalysis.confidence,
        suggestedBehavior: silenceAnalysis.suggestedResponse,
        timestamp: Date.now(),
      });
      diag.state('🚀 Dispatched silence_analyzed signal to avatar', {
        silenceType: silenceAnalysis.type,
        durationMs: silenceDurationMs,
      });
    }, 'dispatch-silence-analyzed-signal');

    try {
      const bthSilenceAnalysis = processSilenceWithInterpreter(
        {
          durationMs: silenceDurationMs,
          precedingTopic: silenceContext.topicsDiscussed.slice(-1)[0],
          precedingEmotion: userData.lastEmotionAnalysis?.primary,
          precedingUserMessage: silenceContext.lastUserMessage,
          voiceMarkersBefore: {
            breathPattern: 'normal',
            microSounds: [],
            energyJustBefore: userData.voiceEmotion?.prosody?.energyMean ?? 0.5,
            emotionJustBefore: userData.lastEmotionAnalysis?.primary,
          },
          conversationPhase:
            (userData.turnCount ?? 0) < 3
              ? 'opening'
              : (userData.turnCount ?? 0) > 20
                ? 'closing'
                : silenceContext.recentEmotionalTone === 'heavy'
                  ? 'deep'
                  : 'middle',
        },
        { userId, sessionId, personaId, turnCount: userData.turnCount || 0 }
      );

      if (bthSilenceAnalysis) {
        (userData as Record<string, unknown>).betterThanHumanSilence = bthSilenceAnalysis;
      }
    } catch (bthErr) {
      onDebugError(bthErr, 'Better Than Human silence analysis failed');
    }
  } catch (silenceErr) {
    onDebugError(silenceErr, 'Silence analysis failed');
  }
}

function deliverMediumSilenceGuidance(input: AwaySilenceAnalysisInput): boolean {
  const {
    personaId,
    silenceDurationMs,
    silenceDurationSec,
    silenceResponseCount,
    lastBackchannelAt,
    userData,
    silenceContext,
    conversationManager,
    activeListening,
    sayWithInterruptAwareness,
    recordVoicePrintApplied,
    onDebugError,
  } = input;

  if (
    silenceDurationSec < MEDIUM_SILENCE_THRESHOLD_SEC ||
    silenceDurationSec >= 10 ||
    silenceResponseCount !== 0 ||
    Date.now() - lastBackchannelAt <= MEDIUM_SILENCE_COOLDOWN_MS ||
    conversationManager.isAgentSpeaking() ||
    (userData.turnCount || 0) < 2
  ) {
    return false;
  }

  const isEmotionalMoment = silenceContext.recentEmotionalTone === 'heavy';
  if (isEmotionalMoment && silenceDurationSec < 6) return false;

  let spokeBackchannel = false;
  const silenceBackchannel = activeListening.getSilenceBackchannel(personaId, {
    silenceDurationMs,
    userJustSharedPersonal: isEmotionalMoment,
    userIsProcessingEmotions: isEmotionalMoment,
    lastUserEmotion: userData.lastEmotionAnalysis?.primary,
    turnCount: userData.turnCount || 0,
  });

  if (silenceBackchannel) {
    try {
      void sayWithInterruptAwareness(silenceBackchannel.ssml, { allowInterruptions: true });
      spokeBackchannel = true;
      diag.state('Silence-aware backchannel', {
        phrase: silenceBackchannel.verbal,
        silenceSec: Math.round(silenceDurationSec),
        type: silenceBackchannel.type,
      });
    } catch (e) {
      onDebugError(e, 'Failed to say silence backchannel');
    }
  }

  if (userData?.pendingVoiceInsight && !userData.deliveredVoiceInsight && silenceDurationSec >= 4) {
    try {
      const insight = userData.pendingVoiceInsight;
      if (insight.confidence > 0.6) {
        void sayWithInterruptAwareness(`<break time="300ms"/>${insight.ssml}`, {
          allowInterruptions: true,
        });
        userData.deliveredVoiceInsight = true;
        userData.pendingVoiceInsight = undefined;
        diag.state('Delivered voice state insight', {
          emotion: insight.emotion,
          confidence: insight.confidence,
        });
        recordVoicePrintApplied(insight.emotion, insight.confidence);
      }
    } catch (insightErr) {
      onDebugError(insightErr, 'Failed to deliver voice insight');
    }
  }

  return spokeBackchannel;
}

/**
 * Analyze a meaningful away-state silence and deliver medium-silence
 * backchannels or pending voice insights when appropriate.
 */
export function runAwaySilenceAnalysis(input: AwaySilenceAnalysisInput): boolean {
  analyzeMeaningfulSilence(input);
  return deliverMediumSilenceGuidance(input);
}

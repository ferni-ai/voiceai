/**
 * Post-turn personality moment recording and Personality V2 signal dispatch.
 * Extracted from turn-handler.ts to keep the main turn pipeline modular.
 *
 * @module agents/voice-agent/turn-personality-recording
 */

import type { PersonaConfig } from '../../personas/index.js';
import { diag } from '../../services/diagnostic-logger.js';
import { fireAndForget } from '../../utils/safe-fire-and-forget.js';
import type { UserData } from '../shared/types.js';
import { momentRecorder, type TurnHold } from './crisis-turn-memory.js';

interface PersonalityRecordingInput {
  userId: string;
  personaId: PersonaConfig['id'];
  userText: string;
  emotionalIntensity: number;
  primaryEmotion: string;
  userData: UserData;
  hold: TurnHold;
  sendDataMessage: (type: string, payload: Record<string, unknown>) => Promise<void>;
}

/**
 * Detect and record significant shared moments (breakthrough, vulnerability,
 * celebration, crisis support, laughter, deep conversation) to both
 * RelationshipEngine and PersonalityService v2.
 */
export function scheduleUnifiedPersonalityRecording(input: PersonalityRecordingInput): void {
  const {
    userId,
    personaId,
    userText,
    emotionalIntensity,
    primaryEmotion,
    userData,
    hold,
    sendDataMessage,
  } = input;

  fireAndForget(async () => {
    try {
      const { recordUnifiedMoment } =
        await import('../../personality/bridge/personality-bridge.js');
      const record = momentRecorder(recordUnifiedMoment, await hold());

      const prosody = userData.voiceEmotion?.prosody;
      const voiceFeatures = prosody
        ? {
            pitchMean: prosody.pitchMean,
            pitchVariation: prosody.pitchRange,
            speakingRate: prosody.speechRate,
            energyLevel: prosody.energyMean,
            jitter: prosody.jitter,
            shimmer: prosody.shimmer,
          }
        : undefined;

      const base = { userId, personaId, message: userText, voiceFeatures, sendDataMessage };

      const isBreakthrough =
        emotionalIntensity > 0.7 &&
        /realize|understand|get it|makes sense|aha|finally|never thought|see now/i.test(userText);
      if (isBreakthrough) {
        await record({
          ...base,
          type: 'breakthrough',
          emotionalIntensity,
          details: {
            userPhrase: userText.slice(0, 200),
            significance: Math.min(0.9, emotionalIntensity),
          },
        });
      }

      const isVulnerable =
        emotionalIntensity > 0.5 &&
        /scared|afraid|worried|anxious|struggling|hard for me|admit|never told|confess/i.test(
          userText
        );
      if (isVulnerable) {
        await record({
          ...base,
          type: 'vulnerability',
          emotionalIntensity,
          details: {
            userPhrase: userText.slice(0, 200),
            significance: Math.min(0.85, emotionalIntensity),
          },
        });
      }

      const isCelebration =
        /got the job|passed|won|achieved|made it|succeeded|promotion|accepted|engaged|married|pregnant|baby/i.test(
          userText
        );
      if (isCelebration) {
        await record({
          ...base,
          type: 'celebration',
          emotionalIntensity: 0.8,
          details: { userPhrase: userText.slice(0, 200), significance: 0.8 },
        });
      }

      const isCrisis =
        emotionalIntensity > 0.8 &&
        ['sad', 'anxious', 'afraid', 'angry', 'frustrated', 'hopeless'].includes(primaryEmotion);
      if (isCrisis) {
        await record({
          ...base,
          type: 'crisis_support',
          emotionalIntensity: 0.9,
          details: { significance: 0.9 },
        });
      }

      const isLaughter =
        /haha|lol|that's funny|you're funny|made me laugh|hilarious|cracking up/i.test(userText);
      if (isLaughter) {
        await record({
          ...base,
          type: 'laughter',
          emotionalIntensity: 0.6,
          details: { userPhrase: userText.slice(0, 100), significance: 0.6 },
        });
      }

      const wordCount = userText.split(/\s+/).filter(Boolean).length;
      const isDeepConversation =
        wordCount > 100 &&
        emotionalIntensity > 0.5 &&
        /life|meaning|purpose|values|believe|important|matter|death|love|fear|hope|dream/i.test(
          userText
        );
      if (isDeepConversation) {
        await record({
          ...base,
          type: 'deep_conversation',
          emotionalIntensity: 0.75,
          details: { userPhrase: userText.slice(0, 200), significance: 0.75 },
        });
      }
    } catch {
      // Non-critical - personality moment detection is enhancement
    }
  }, 'unified-personality-recording');
}

/**
 * Dispatch Personality V2 frontend signals (anticipation, vulnerability,
 * pattern surfacing, and growth celebrations) stored on `userData`.
 */
export function schedulePersonalityV2SignalDispatch(
  userData: UserData,
  sendDataMessage: (type: string, payload: Record<string, unknown>) => Promise<void>
): void {
  fireAndForget(async () => {
    try {
      const v2Signals = (
        userData as {
          personalityV2Signals?: import('../../intelligence/context-builders/personality-context.js').PersonalityV2Signals;
        }
      ).personalityV2Signals;
      if (!v2Signals) return;

      const {
        dispatchAnticipationSignal,
        dispatchVulnerabilitySignal,
        dispatchPatternSurfacingSignal,
        dispatchGrowthCelebrationSignal,
      } = await import('../../personality/bridge/signal-dispatchers.js');

      if (v2Signals.anticipatedEmotion) {
        await dispatchAnticipationSignal(sendDataMessage, v2Signals.anticipatedEmotion);
        diag.debug('🔮 Dispatched anticipation signal', {
          emotion: v2Signals.anticipatedEmotion.emotion,
        });
      }

      if (v2Signals.pendingVulnerabilities?.length) {
        for (const vuln of v2Signals.pendingVulnerabilities) {
          const deposit: import('../../personality/bridge/signal-dispatchers.js').VulnerabilityData =
            {
              level: vuln.level,
              category: vuln.category,
              isFirstTime: vuln.isFirstTime,
              acknowledgment: vuln.suggestedAcknowledgment,
            };
          await dispatchVulnerabilitySignal(sendDataMessage, deposit, vuln.isFirstTime);
        }
        diag.debug('💜 Dispatched vulnerability signals', {
          count: v2Signals.pendingVulnerabilities.length,
        });
      }

      if (v2Signals.surfaceablePatterns?.length) {
        for (const pattern of v2Signals.surfaceablePatterns) {
          const emotionalPattern = {
            patternType: pattern.patternType,
            description: pattern.description,
            confidence: pattern.confidence,
            insightToShare: pattern.insightToShare,
            isReadyToSurface: true,
          } as import('../../personality/domain/model/emotional-pattern.js').EmotionalPattern;
          await dispatchPatternSurfacingSignal(sendDataMessage, emotionalPattern);
        }
        diag.debug('🔍 Dispatched pattern signals', {
          count: v2Signals.surfaceablePatterns.length,
        });
      }

      if (v2Signals.celebratableMilestones?.length) {
        for (const milestone of v2Signals.celebratableMilestones) {
          const growthMilestone: import('../../personality/bridge/signal-dispatchers.js').GrowthMilestoneData =
            {
              area: milestone.area,
              significance: milestone.significance,
              description: milestone.description,
              celebrationMessage: milestone.celebrationMessage,
              isReadyToCelebrate: true,
            };
          await dispatchGrowthCelebrationSignal(sendDataMessage, growthMilestone);
        }
        diag.debug('🌱 Dispatched growth signals', {
          count: v2Signals.celebratableMilestones.length,
        });
      }

      delete (userData as { personalityV2Signals?: unknown }).personalityV2Signals;
    } catch {
      // Non-critical - signal dispatch is enhancement
    }
  }, 'personality-signal-dispatch');
}

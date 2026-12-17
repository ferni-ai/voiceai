/**
 * Emotion Event Dispatcher
 *
 * Dispatches humanization signals to the frontend based on emotional state analysis
 * and holistic NLU context, and re-exports the Luxo expression, micro-expression,
 * BTH signal dispatcher, and BTH signal detection modules.
 *
 * @module EmotionEventDispatcher
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  getConcernLevelFromDistress,
  CONCERN_MIN_DISTRESS,
  EMOTION_TO_CONCERN_TYPE,
  MISMATCH_MIN_CONFIDENCE,
  TRAJECTORY_IMPROVING_HIGH,
  TRAJECTORY_DECLINING_CONCERN,
  EXCITEMENT_HIGH_INTENSITY,
  CONCERN_EMOTION_INTENSITIES,
  EMOTION_THRESHOLDS,
  DEFAULT_EXPRESSION_INTENSITY,
} from '../../config/emotion-thresholds.js';
import type { EmotionalState } from '../processors/types.js';
import type { HolisticContextSummary } from '../../tools/semantic-router/types.js';
import {
  dispatchExpressionUpdate,
  type SendDataMessageFn,
  type LuxoExpressionId,
  type ExpressionUpdatePayload,
} from './luxo-expression-dispatch.js';
import { dispatchMicroExpression, type MicroExpressionSubtype } from './bth-micro-expressions.js';
import {
  dispatchEmotionalBondDeepen,
  dispatchProtectiveInstinct,
  dispatchSpontaneousDelight,
  dispatchInsideJokeCallback,
  dispatchSuperhumanObservation,
  dispatchVisibleVulnerability,
  dispatchTemporalInsight,
  dispatchMetaRelationshipMoment,
} from './bth-signal-dispatchers.js';
import {
  dispatchSomaticPresence,
  dispatchAnticipatoryPresence,
  dispatchSilenceAnalyzed,
} from './bth-presence-dispatchers.js';
import {
  detectUserDelight,
  detectUserDelightWithContext,
  detectVulnerabilityInResponse,
  detectVulnerabilityWithContext,
  detectMetaRelationship,
  detectTemporalInsight,
} from './bth-signal-detectors.js';

export {
  dispatchExpressionUpdate,
  dispatchMicroExpression,
  dispatchEmotionalBondDeepen,
  dispatchProtectiveInstinct,
  dispatchSpontaneousDelight,
  dispatchInsideJokeCallback,
  dispatchSuperhumanObservation,
  dispatchVisibleVulnerability,
  dispatchTemporalInsight,
  dispatchMetaRelationshipMoment,
  dispatchSomaticPresence,
  dispatchAnticipatoryPresence,
  dispatchSilenceAnalyzed,
  detectUserDelight,
  detectUserDelightWithContext,
  detectVulnerabilityInResponse,
  detectVulnerabilityWithContext,
  detectMetaRelationship,
  detectTemporalInsight,
};

export type {
  SendDataMessageFn,
  LuxoExpressionId,
  ExpressionUpdatePayload,
  MicroExpressionSubtype,
};

const log = createLogger({ module: 'EmotionEventDispatcher' });

// ============================================================================
// TYPES
// ============================================================================

/** Mismatch result from voice-text analysis. */
export interface MismatchResult {
  hasMismatch: boolean;
  type: string;
  confidence: number;
  voiceEmotion?: string;
  textEmotion?: string;
  guidance?: string;
}

/** Extended emotional state that includes mismatch data. */
export type EmotionalStateWithMismatch = EmotionalState & {
  mismatch?: MismatchResult;
};

/** Options for dispatching emotion events. */
export interface EmotionDispatchOptions {
  emotionalState: EmotionalStateWithMismatch;
  userId: string;
  personaId: string;
  sessionId?: string;
}

/**
 * Humanization signal types that match frontend expectations.
 * @see apps/web/src/services/humanization-bridge.service.ts
 */
export type HumanizationSignalType =
  | 'concern_detected'
  | 'voice_state_detected'
  | 'emotional_trajectory'
  | 'vulnerability'
  | 'breakthrough'
  | 'high_engagement'
  | 'disengagement'
  | 'emotional_bond_deepen'
  | 'protective_instinct'
  | 'spontaneous_delight'
  | 'inside_joke_callback'
  | 'superhuman_observation'
  | 'visible_vulnerability'
  | 'temporal_insight'
  | 'meta_relationship_moment'
  | 'somatic_presence'
  | 'anticipatory_presence'
  | 'silence_analyzed'
  | 'micro_expression';

/** Humanization signal payload. */
export interface HumanizationSignal {
  type: 'humanization_signal';
  signalType: HumanizationSignalType;
  intensity?: number;
  concernLevel?: 'none' | 'mild' | 'moderate' | 'elevated' | 'crisis';
  concernType?: string;
  voiceState?: string;
  emotionalTrajectory?: string;
  mismatchType?: string;
  timestamp: number;
  observationType?: 'pattern' | 'correlation' | 'temporal' | 'insight';
  observationContent?: string;
  memoryReference?: string;
  relationshipContext?: string;
  timeContext?: 'late_night' | 'early_morning' | 'weekend' | 'monday' | 'evening';
  vulnerabilityType?: 'uncertainty' | 'admission' | 'reflection' | 'growth';
  somaticType?: 'breathing' | 'settling' | 'grounding' | 'pause';
  silenceType?:
    | 'processing'
    | 'emotional'
    | 'resistant'
    | 'confused'
    | 'reflective'
    | 'contemplative'
    | 'disconnection'
    | 'unknown';
  silenceDurationMs?: number;
  suggestedBehavior?: string;
  microExpressionSubtype?: MicroExpressionSubtype;
  durationMs?: number;
}

/** Options for dispatching holistic NLU events. */
export interface HolisticDispatchOptions {
  holisticContext: HolisticContextSummary;
  userId: string;
  personaId: string;
  sessionId?: string;
}

// ============================================================================
// MAIN EMOTION EVENT DISPATCHER
// ============================================================================

function getConcernType(emotionalState: EmotionalStateWithMismatch): string | undefined {
  const { primary, distressLevel } = emotionalState;
  if (distressLevel < CONCERN_MIN_DISTRESS) return undefined;
  return EMOTION_TO_CONCERN_TYPE[primary] || 'distress';
}

/**
 * Dispatch emotion events to the frontend based on emotional state analysis.
 */
export async function dispatchEmotionEvents(
  options: EmotionDispatchOptions,
  sendDataMessage: SendDataMessageFn
): Promise<void> {
  const { emotionalState, userId, personaId } = options;
  const { distressLevel, trajectory, mismatch, primary, intensity } = emotionalState;

  try {
    const concernLevel = getConcernLevelFromDistress(distressLevel);

    if (concernLevel !== 'none') {
      const concernType = getConcernType(emotionalState);

      await sendDataMessage('humanization_signal', {
        signalType: 'concern_detected',
        concernLevel,
        concernType,
        intensity: distressLevel,
        timestamp: Date.now(),
      });

      await dispatchMicroExpression('concern_flash', sendDataMessage, distressLevel, undefined, 60);

      log.debug(
        { userId, concernLevel, concernType },
        '🚀 Dispatched concern detection to frontend'
      );
    }

    if (mismatch?.hasMismatch && mismatch.confidence > MISMATCH_MIN_CONFIDENCE) {
      await sendDataMessage('humanization_signal', {
        signalType: 'voice_state_detected',
        voiceState: mismatch.type,
        intensity: mismatch.confidence,
        mismatchType: mismatch.type,
        concernLevel: concernLevel !== 'none' ? concernLevel : undefined,
        timestamp: Date.now(),
      });

      log.debug(
        { userId, mismatchType: mismatch.type, confidence: mismatch.confidence },
        '🚀 Dispatched voice-text mismatch to frontend'
      );
    }

    if (trajectory === 'improving' && intensity > TRAJECTORY_IMPROVING_HIGH) {
      await sendDataMessage('humanization_signal', {
        signalType: 'emotional_trajectory',
        emotionalTrajectory: 'de_escalating',
        intensity,
        timestamp: Date.now(),
      });
      log.debug({ userId, trajectory }, '🚀 Dispatched positive trajectory signal');
    } else if (trajectory === 'declining' && intensity > TRAJECTORY_DECLINING_CONCERN) {
      await sendDataMessage('humanization_signal', {
        signalType: 'emotional_trajectory',
        emotionalTrajectory: 'escalating',
        intensity,
        concernLevel: concernLevel !== 'none' ? concernLevel : 'mild',
        timestamp: Date.now(),
      });
      log.debug({ userId, trajectory }, '🚀 Dispatched declining trajectory signal');
    } else if (trajectory === 'volatile') {
      await sendDataMessage('humanization_signal', {
        signalType: 'emotional_trajectory',
        emotionalTrajectory: 'volatile',
        intensity,
        timestamp: Date.now(),
      });
      log.debug({ userId, trajectory }, '🚀 Dispatched volatile trajectory signal');
    }

    if (primary === 'excited' && intensity > EXCITEMENT_HIGH_INTENSITY) {
      await sendDataMessage('humanization_signal', {
        signalType: 'high_engagement',
        intensity,
        timestamp: Date.now(),
      });
      log.debug({ userId, intensity }, '🚀 Dispatched high engagement signal');
    }
  } catch (error) {
    log.warn({ error: String(error), userId, personaId }, 'Emotion event dispatch failed');
  }
}

// ============================================================================
// HOLISTIC NLU EVENT DISPATCH
// ============================================================================

function mapEmotionToSignal(
  emotionType: string | undefined,
  sentiment: string
): { signalType: HumanizationSignalType; intensity: number } | null {
  if (sentiment === 'crisis') {
    return { signalType: 'concern_detected', intensity: 1.0 };
  }

  if (emotionType && CONCERN_EMOTION_INTENSITIES[emotionType] !== undefined) {
    return {
      signalType: 'concern_detected',
      intensity: CONCERN_EMOTION_INTENSITIES[emotionType],
    };
  }

  const positiveEmotions = ['happy', 'excited', 'loving', 'anticipating', 'curious'];
  if (emotionType && positiveEmotions.includes(emotionType)) {
    return { signalType: 'high_engagement', intensity: DEFAULT_EXPRESSION_INTENSITY };
  }

  return null;
}

function mapRelationshipToSignal(
  relationshipType: string | undefined,
  relationshipSentiment: string | undefined
): { signalType: HumanizationSignalType; intensity: number } | null {
  if (relationshipSentiment === 'personal') {
    const familyRelations = ['family_immediate', 'family_extended', 'romantic'];
    if (relationshipType && familyRelations.includes(relationshipType)) {
      return { signalType: 'emotional_trajectory', intensity: 0.7 };
    }
    if (relationshipType === 'friends') {
      return { signalType: 'emotional_trajectory', intensity: 0.5 };
    }
  }

  return null;
}

/**
 * Dispatch holistic NLU events to the frontend before the LLM runs,
 * enabling anticipatory avatar responses.
 */
export async function dispatchHolisticEvents(
  options: HolisticDispatchOptions,
  sendDataMessage: SendDataMessageFn
): Promise<void> {
  const { holisticContext, userId, personaId } = options;
  const {
    emotionType,
    sentiment,
    isCrisis,
    urgency,
    relationshipType,
    relationshipSentiment,
    isCompoundIntent,
  } = holisticContext;

  try {
    if (isCrisis || sentiment === 'crisis' || urgency === 'critical') {
      await sendDataMessage('humanization_signal', {
        signalType: 'concern_detected',
        concernLevel: 'crisis',
        concernType: emotionType || 'crisis',
        intensity: 1.0,
        timestamp: Date.now(),
        source: 'holistic_nlu',
      });
      log.info(
        { userId, emotionType, urgency },
        '🚨 HOLISTIC: Crisis signal dispatched to frontend'
      );
      return;
    }

    const emotionSignal = mapEmotionToSignal(emotionType, sentiment);
    if (emotionSignal) {
      const concernLevel =
        emotionSignal.intensity >= EMOTION_THRESHOLDS.elevated.distress
          ? 'elevated'
          : emotionSignal.intensity >= EMOTION_THRESHOLDS.moderate.distress
            ? 'moderate'
            : 'mild';

      await sendDataMessage('humanization_signal', {
        signalType: emotionSignal.signalType,
        concernLevel: emotionSignal.signalType === 'concern_detected' ? concernLevel : undefined,
        concernType: emotionType,
        intensity: emotionSignal.intensity,
        timestamp: Date.now(),
        source: 'holistic_nlu',
      });
      log.debug(
        { userId, emotionType, signalType: emotionSignal.signalType },
        '🧠 HOLISTIC: Emotion signal dispatched'
      );
    }

    const relationshipSignal = mapRelationshipToSignal(relationshipType, relationshipSentiment);
    if (relationshipSignal) {
      await sendDataMessage('humanization_signal', {
        signalType: relationshipSignal.signalType,
        emotionalTrajectory: 'deepening',
        intensity: relationshipSignal.intensity,
        timestamp: Date.now(),
        source: 'holistic_nlu',
        relationshipType,
      });
      log.debug(
        { userId, relationshipType, relationshipSentiment },
        '💞 HOLISTIC: Relationship warmth signal dispatched'
      );
    }

    if (isCompoundIntent) {
      await sendDataMessage('humanization_signal', {
        signalType: 'high_engagement',
        intensity: 0.6,
        timestamp: Date.now(),
        source: 'holistic_nlu',
        reason: 'compound_intent',
      });
      log.debug({ userId }, '🎯 HOLISTIC: Compound intent - active listening triggered');
    }
  } catch (error) {
    log.warn({ error: String(error), userId, personaId }, 'Holistic event dispatch failed');
  }
}

/**
 * Combine humanization signal dispatch with a matching Luxo expression update.
 */
export async function dispatchEmotionWithExpression(
  options: EmotionDispatchOptions,
  sendDataMessage: SendDataMessageFn
): Promise<void> {
  await dispatchEmotionEvents(options, sendDataMessage);

  const { primary, intensity, distressLevel } = options.emotionalState;

  if (distressLevel > CONCERN_MIN_DISTRESS) {
    const concernLevel = getConcernLevelFromDistress(distressLevel);
    await dispatchExpressionUpdate(
      { concernLevel, intensity: distressLevel, duration: 400 },
      sendDataMessage
    );
  } else {
    await dispatchExpressionUpdate({ emotion: primary, intensity, duration: 300 }, sendDataMessage);
  }
}

/** Get appropriate time context for anticipatory presence. */
export function getTimeContext():
  'late_night' | 'early_morning' | 'weekend' | 'monday' | 'evening' | null {
  const now = new Date();
  const hour = now.getHours();
  const day = now.getDay();

  if (hour >= 23 || hour < 4) return 'late_night';
  if (hour >= 4 && hour < 6) return 'early_morning';
  if (day === 0 || day === 6) return 'weekend';
  if (day === 1 && hour < 12) return 'monday';
  if (hour >= 18 && hour < 22) return 'evening';

  return null;
}

export default dispatchEmotionEvents;

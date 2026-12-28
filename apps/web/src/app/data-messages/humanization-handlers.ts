/**
 * Humanization, Quality Metrics & Personality Signal Handlers
 *
 * Bridges backend emotional intelligence signals to frontend EQ and animation systems.
 */

import type { BetterThanHumanSignal } from '../../eq/index.js';
import {
  handleEmotionEvent,
  handleMomentTrigger,
  setEmotionalState,
  type EmotionCategory,
} from '../../systems/index.js';
import { ferni } from '../../ui/better-than-human.ui.js';
import { ferniExpressions } from '../../ui/ferni-expressions.ui.js';
import { createLogger } from '../../utils/logger.js';
import type {
  DataMessageDeps,
  HumanizationSignalEvent,
  PersonalitySignalsEvent,
  QualityMetricsEvent,
} from './types.js';

const log = createLogger('DataMessageHandlers');

type BthDeps = Pick<DataMessageDeps, 'emitBthSignal' | 'toBthSignalType'>;

const HUMANIZATION_EMOTION_MAP: Partial<Record<string, EmotionCategory>> = {
  concern_detected: 'concern',
  vulnerability: 'vulnerability',
  breakthrough: 'celebration',
  high_engagement: 'excitement',
  disengagement: 'reflection',
  emotional_trajectory: 'anticipation',
  emotional_bond_deepen: 'tenderness',
  protective_instinct: 'concern',
  spontaneous_delight: 'celebration',
  inside_joke_callback: 'joy',
  superhuman_observation: 'reflection',
  visible_vulnerability: 'vulnerability',
  temporal_insight: 'reflection',
  meta_relationship_moment: 'tenderness',
  somatic_presence: 'calm',
  anticipatory_presence: 'anticipation',
  silence_analyzed: 'reflection',
};

function handleConcernSignal(event: HumanizationSignalEvent): void {
  const { playMicroExpression } = ferni;
  if (event.concernLevel === 'crisis') {
    playMicroExpression('protective');
    ferniExpressions.setExpression('holdingSpace', 800, 5000);
    ferni.analyzeConcern({ voiceStrain: 1.0, voiceBreaking: true });
  } else if (event.concernLevel === 'elevated') {
    playMicroExpression('concern_flash');
    ferniExpressions.setExpression('attentive', 500, 3000);
    ferni.analyzeConcern({ voiceStrain: 0.8 });
  } else if (event.concernLevel === 'moderate') {
    playMicroExpression('warmth_pulse');
    ferniExpressions.setExpression('attentive', 400, 2000);
    ferni.analyzeConcern({ voiceStrain: 0.5 });
  } else {
    playMicroExpression('noticing');
  }
}

function handleTrajectorySignal(event: HumanizationSignalEvent): void {
  const { playMicroExpression } = ferni;
  if (event.emotionalTrajectory === 'escalating') {
    playMicroExpression('warmth_pulse');
    ferniExpressions.setExpression('attentive', 400, 3000);
  } else if (event.emotionalTrajectory === 'de_escalating') {
    playMicroExpression('recognition');
    ferniExpressions.setExpression('present', 300, 2000);
  } else if (event.emotionalTrajectory === 'volatile') {
    playMicroExpression('noticing');
    ferniExpressions.setExpression('holdingSpace', 500, 4000);
  }
}

function handleSilenceSignal(event: HumanizationSignalEvent): void {
  const { playMicroExpression } = ferni;
  const silenceType = event.silenceType ?? 'unknown';
  if (
    silenceType === 'emotional' ||
    silenceType === 'reflective' ||
    silenceType === 'contemplative'
  ) {
    playMicroExpression('warmth_pulse');
    ferniExpressions.setExpression('holdingSpace', 500, 4000);
  } else if (silenceType === 'confused' || silenceType === 'resistant') {
    playMicroExpression('noticing');
    ferniExpressions.setExpression('attentive', 400, 3000);
  } else if (silenceType === 'processing') {
    playMicroExpression('recognition');
    ferniExpressions.setExpression('present', 300, 2000);
  }
  log.debug('🤫 Silence analyzed:', { silenceType, duration: event.silenceDurationMs });
}

function delegateBthSignal(event: HumanizationSignalEvent, intensity: number, deps: BthDeps): void {
  const bthSignal: BetterThanHumanSignal = {
    signalType: deps.toBthSignalType(event.signalType),
    intensity,
    bondLevel: event.bondLevel,
    trigger: event.trigger,
    memoryReference: event.memoryReference,
    observationType: event.observationType,
    observationContent: event.observationContent,
    vulnerabilityType: event.vulnerabilityType,
    timeSpan: event.timeSpan,
    relationshipContext: event.relationshipContext,
    somaticType: event.somaticType,
    timeContext: event.timeContext,
  };
  deps.emitBthSignal(bthSignal);
  log.debug('🧠 BTH signal delegated to EQ bridge:', event.signalType);
}

/**
 * Handle humanization signals from the backend emotion dispatcher.
 */
export function handleHumanizationSignal(event: HumanizationSignalEvent, deps: BthDeps): void {
  const { signalType, intensity = 0.7 } = event;

  log.info('🚀 BETTER THAN HUMAN: Humanization signal received', {
    signalType,
    intensity,
    concernLevel: event.concernLevel,
  });

  const { playMicroExpression } = ferni;

  switch (signalType) {
    case 'concern_detected':
      handleConcernSignal(event);
      break;

    case 'voice_state_detected':
      playMicroExpression('concern_flash');
      ferniExpressions.setExpression('contemplative', 400, 2500);
      log.info('🛡️ Voice-text mismatch detected:', event.mismatchType);
      break;

    case 'emotional_trajectory':
      handleTrajectorySignal(event);
      break;

    case 'high_engagement':
      playMicroExpression('delight_flash');
      ferniExpressions.setExpression(intensity > 0.8 ? 'excited' : 'happy', 300, 1500);
      break;

    case 'disengagement':
      playMicroExpression('interest_flash');
      ferniExpressions.setExpression('curious', 400, 2000);
      break;

    case 'vulnerability':
      playMicroExpression('warmth_pulse');
      ferniExpressions.setExpression('holdingSpace', 600, 4000);
      handleMomentTrigger('holding_space');
      setEmotionalState('vulnerability');
      break;

    case 'breakthrough':
      playMicroExpression('delight_flash');
      setTimeout(() => {
        playMicroExpression('recognition');
      }, 100);
      ferniExpressions.setExpression('pleased', 500, 2000);
      handleMomentTrigger('breakthrough');
      setEmotionalState('celebration');
      break;

    case 'silence_analyzed':
      handleSilenceSignal(event);
      break;

    default:
      delegateBthSignal(event, intensity, deps);
      break;
  }

  const mappedEmotion = HUMANIZATION_EMOTION_MAP[signalType];
  if (mappedEmotion) {
    handleEmotionEvent({
      emotion: mappedEmotion,
      intensity,
      trigger: signalType,
    });
  }
}

/**
 * Handle quality metrics from Qwen session manager.
 */
export function handleQualityMetrics(event: QualityMetricsEvent): void {
  const metrics = event.qualityMetrics;
  if (!metrics) return;

  log.debug('BTH (Qwen): quality metrics', {
    averageDepth: metrics.averageDepth,
    engagementTrend: metrics.engagementTrend,
    emotionalRange: metrics.emotionalRange,
  });

  const { playMicroExpression } = ferni;
  const engagement = metrics.engagementTrend ?? 0;
  const depth = metrics.averageDepth ?? 0;

  if (engagement > 0.5 || depth > 0.5) {
    playMicroExpression('recognition');
  } else if (engagement > 0.3) {
    playMicroExpression('warmth_pulse');
  }
}

/**
 * Handle personality signals from Qwen session manager.
 */
export function handlePersonalitySignals(event: PersonalitySignalsEvent, deps: BthDeps): void {
  const context = event.personalityContext;
  if (context == null) return;

  log.debug('BTH (Qwen): personality signals received');

  const { playMicroExpression } = ferni;
  const payload = context as Record<string, unknown>;
  const signalType = payload['signalType'];

  if (typeof signalType === 'string' && signalType) {
    const bthSignal: BetterThanHumanSignal = {
      signalType: deps.toBthSignalType(signalType),
      intensity: (payload['intensity'] as number | undefined) ?? 0.7,
    };
    deps.emitBthSignal(bthSignal);
  } else {
    playMicroExpression('warmth_pulse');
  }
}

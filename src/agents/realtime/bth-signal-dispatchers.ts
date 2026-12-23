/**
 * Better Than Human (BTH) relational & insight signal dispatchers.
 *
 * Dispatches BTH avatar/EQ humanization signals for bond deepening, protective
 * instinct, spontaneous delight, inside jokes, superhuman observations,
 * visible vulnerability, temporal insight, and meta-relationship moments.
 *
 * @module BthSignalDispatchers
 */

import { createLogger } from '../../utils/safe-logger.js';
import { getBetterThanHumanTelemetry } from '../../services/analytics/better-than-human-telemetry.js';
import {
  DEFAULT_EXPRESSION_INTENSITY,
  MICRO_EXPRESSION_INTENSITIES,
} from '../../config/emotion-thresholds.js';
import type { SendDataMessageFn } from './luxo-expression-dispatch.js';
import { dispatchMicroExpression, type BTHTelemetryContext } from './bth-micro-expressions.js';

const log = createLogger({ module: 'EmotionEventDispatcher' });

async function dispatchBthSignal(
  sendDataMessage: SendDataMessageFn,
  signalType: string,
  fields: Record<string, unknown>,
  afterSend?: () => Promise<void> | void
): Promise<void> {
  try {
    await sendDataMessage('humanization_signal', { signalType, ...fields, timestamp: Date.now() });
    if (afterSend) {
      await afterSend();
    }
  } catch (error) {
    log.warn({ error: String(error) }, `${signalType} dispatch failed`);
  }
}

/** 1. EMOTIONAL BOND DEEPEN - Relationship strengthening detected. */
export async function dispatchEmotionalBondDeepen(
  sendDataMessage: SendDataMessageFn,
  context: { trigger: string; intensity?: number; relationshipContext?: string }
): Promise<void> {
  await dispatchBthSignal(
    sendDataMessage,
    'emotional_bond_deepen',
    {
      intensity: context.intensity ?? DEFAULT_EXPRESSION_INTENSITY,
      relationshipContext: context.relationshipContext,
    },
    () => {
      log.debug(
        { triggerLength: context.trigger.length },
        '💞 BTH: Emotional bond deepen signal dispatched'
      );
    }
  );
}

/** 2. PROTECTIVE INSTINCT - Sensing user vulnerability / voice-text mismatch. */
export async function dispatchProtectiveInstinct(
  sendDataMessage: SendDataMessageFn,
  context: {
    mismatchType?: string;
    voiceEmotion?: string;
    textEmotion?: string;
    intensity?: number;
  }
): Promise<void> {
  await dispatchBthSignal(
    sendDataMessage,
    'protective_instinct',
    {
      intensity: context.intensity ?? 0.8,
      mismatchType: context.mismatchType,
      voiceState: context.voiceEmotion,
    },
    () => {
      log.debug(
        { mismatchType: context.mismatchType },
        '🛡️ BTH: Protective instinct signal dispatched'
      );
    }
  );
}

/** 3. SPONTANEOUS DELIGHT - User shares joy/achievement. */
export async function dispatchSpontaneousDelight(
  sendDataMessage: SendDataMessageFn,
  context: { trigger: string; intensity?: number },
  telemetryCtx?: BTHTelemetryContext
): Promise<void> {
  const intensity = context.intensity ?? 0.85;
  await dispatchBthSignal(sendDataMessage, 'spontaneous_delight', { intensity }, async () => {
    await dispatchMicroExpression('delight_flash', sendDataMessage, intensity, telemetryCtx, 100);
    if (telemetryCtx) {
      getBetterThanHumanTelemetry().track(
        'celebration_triggered',
        telemetryCtx.userId,
        telemetryCtx.personaId,
        telemetryCtx.sessionId,
        { trigger: context.trigger, type: 'spontaneous_delight' }
      );
    }
    log.debug(
      { triggerLength: context.trigger.length },
      '🎉 BTH: Spontaneous delight signal dispatched'
    );
  });
}

/** 4. INSIDE JOKE CALLBACK - Referencing shared humor from memory. */
export async function dispatchInsideJokeCallback(
  sendDataMessage: SendDataMessageFn,
  context: { memoryReference: string; intensity?: number },
  telemetryCtx?: BTHTelemetryContext
): Promise<void> {
  await dispatchBthSignal(
    sendDataMessage,
    'inside_joke_callback',
    {
      intensity: context.intensity ?? MICRO_EXPRESSION_INTENSITIES.warmthPulse,
      memoryReference: context.memoryReference,
    },
    async () => {
      await dispatchMicroExpression(
        'insider',
        sendDataMessage,
        context.intensity ?? MICRO_EXPRESSION_INTENSITIES.insider
      );
      if (telemetryCtx) {
        getBetterThanHumanTelemetry().track(
          'quoted_memory_recalled',
          telemetryCtx.userId,
          telemetryCtx.personaId,
          telemetryCtx.sessionId,
          { type: 'inside_joke_callback' }
        );
      }
      log.debug(
        { memoryReferenceLength: context.memoryReference.length },
        '😄 BTH: Inside joke callback dispatched'
      );
    }
  );
}

/** 5. SUPERHUMAN OBSERVATION - Pattern surfacing from cross-session analysis. */
export async function dispatchSuperhumanObservation(
  sendDataMessage: SendDataMessageFn,
  context: {
    observationType: 'pattern' | 'correlation' | 'temporal' | 'insight';
    observationContent: string;
    intensity?: number;
  },
  telemetryCtx?: BTHTelemetryContext
): Promise<void> {
  const intensity = context.intensity ?? MICRO_EXPRESSION_INTENSITIES.noticing;
  await dispatchBthSignal(
    sendDataMessage,
    'superhuman_observation',
    {
      intensity,
      observationType: context.observationType,
      observationContent: context.observationContent,
    },
    async () => {
      await dispatchMicroExpression('noticing', sendDataMessage, intensity);
      if (telemetryCtx) {
        getBetterThanHumanTelemetry().trackPatternSurfaced(
          telemetryCtx.userId,
          telemetryCtx.personaId,
          `superhuman_${context.observationType}`
        );
      }
      log.debug(
        { observationType: context.observationType },
        '🔮 BTH: Superhuman observation signal dispatched'
      );
    }
  );
}

/** 6. VISIBLE VULNERABILITY - Ferni expressing uncertainty/doubt. */
export async function dispatchVisibleVulnerability(
  sendDataMessage: SendDataMessageFn,
  context: {
    vulnerabilityType: 'uncertainty' | 'admission' | 'reflection' | 'growth';
    intensity?: number;
  }
): Promise<void> {
  await dispatchBthSignal(
    sendDataMessage,
    'visible_vulnerability',
    {
      intensity: context.intensity ?? MICRO_EXPRESSION_INTENSITIES.steadyPresence,
      vulnerabilityType: context.vulnerabilityType,
    },
    () => {
      log.debug(
        { vulnerabilityType: context.vulnerabilityType },
        '🌱 BTH: Visible vulnerability signal dispatched'
      );
    }
  );
}

/** 7. TEMPORAL INSIGHT - Cross-session memory comparison. */
export async function dispatchTemporalInsight(
  sendDataMessage: SendDataMessageFn,
  context: { memoryReference: string; timeSpan?: string; intensity?: number },
  telemetryCtx?: BTHTelemetryContext
): Promise<void> {
  const intensity = context.intensity ?? 0.8;
  await dispatchBthSignal(
    sendDataMessage,
    'temporal_insight',
    { intensity, memoryReference: context.memoryReference },
    async () => {
      await dispatchMicroExpression('memory_spark', sendDataMessage, intensity);
      if (telemetryCtx) {
        getBetterThanHumanTelemetry().trackCrossSessionReflection(
          telemetryCtx.userId,
          telemetryCtx.personaId
        );
      }
      log.debug(
        { memoryReferenceLength: context.memoryReference.length },
        '⏳ BTH: Temporal insight dispatched'
      );
    }
  );
}

/** 8. META RELATIONSHIP MOMENT - Commentary on the relationship itself. */
export async function dispatchMetaRelationshipMoment(
  sendDataMessage: SendDataMessageFn,
  context: { relationshipContext: string; intensity?: number }
): Promise<void> {
  await dispatchBthSignal(
    sendDataMessage,
    'meta_relationship_moment',
    {
      intensity: context.intensity ?? MICRO_EXPRESSION_INTENSITIES.warmthPulse,
      relationshipContext: context.relationshipContext,
    },
    async () => {
      await dispatchMicroExpression(
        'warmth_pulse',
        sendDataMessage,
        context.intensity ?? MICRO_EXPRESSION_INTENSITIES.insider
      );
      log.debug(
        { relationshipContext: context.relationshipContext },
        '💝 BTH: Meta relationship moment dispatched'
      );
    }
  );
}

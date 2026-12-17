/**
 * Better Than Human (BTH) presence and silence signal dispatchers.
 *
 * Dispatches somatic presence, anticipatory time-of-day presence, and
 * meaningful silence classification signals to the frontend avatar.
 *
 * @module BthPresenceDispatchers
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

/** 9. SOMATIC PRESENCE - Breathing/settling/grounding cues. */
export async function dispatchSomaticPresence(
  sendDataMessage: SendDataMessageFn,
  context: { somaticType: 'breathing' | 'settling' | 'grounding' | 'pause'; intensity?: number }
): Promise<void> {
  try {
    const intensity = context.intensity ?? MICRO_EXPRESSION_INTENSITIES.steadyPresence;
    await sendDataMessage('humanization_signal', {
      signalType: 'somatic_presence',
      intensity,
      somaticType: context.somaticType,
      timestamp: Date.now(),
    });
    await dispatchMicroExpression('steady_presence', sendDataMessage, intensity);
    log.debug({ somaticType: context.somaticType }, '🧘 BTH: Somatic presence signal dispatched');
  } catch (error) {
    log.warn({ error: String(error) }, 'somatic_presence dispatch failed');
  }
}

/** 10. ANTICIPATORY PRESENCE - Time-of-day awareness. */
export async function dispatchAnticipatoryPresence(
  sendDataMessage: SendDataMessageFn,
  context: {
    timeContext: 'late_night' | 'early_morning' | 'weekend' | 'monday' | 'evening';
    intensity?: number;
  },
  telemetryCtx?: BTHTelemetryContext
): Promise<void> {
  try {
    await sendDataMessage('humanization_signal', {
      signalType: 'anticipatory_presence',
      intensity: context.intensity ?? DEFAULT_EXPRESSION_INTENSITY,
      timeContext: context.timeContext,
      timestamp: Date.now(),
    });
    if (telemetryCtx) {
      getBetterThanHumanTelemetry().trackAnticipation(telemetryCtx.userId, telemetryCtx.personaId);
    }
    log.debug(
      { timeContext: context.timeContext },
      '🌙 BTH: Anticipatory presence signal dispatched'
    );
  } catch (error) {
    log.warn({ error: String(error) }, 'anticipatory_presence dispatch failed');
  }
}

/** 11. SILENCE ANALYZED - Silence classification for avatar expression matching. */
export async function dispatchSilenceAnalyzed(
  sendDataMessage: SendDataMessageFn,
  context: {
    silenceType:
      | 'processing'
      | 'emotional'
      | 'resistant'
      | 'confused'
      | 'reflective'
      | 'contemplative'
      | 'disconnection'
      | 'unknown';
    silenceDurationMs: number;
    suggestedBehavior?: string;
    intensity?: number;
  }
): Promise<void> {
  try {
    await sendDataMessage('humanization_signal', {
      signalType: 'silence_analyzed',
      silenceType: context.silenceType,
      silenceDurationMs: context.silenceDurationMs,
      suggestedBehavior: context.suggestedBehavior,
      intensity: context.intensity ?? DEFAULT_EXPRESSION_INTENSITY,
      timestamp: Date.now(),
    });
    log.debug(
      { silenceType: context.silenceType, durationMs: context.silenceDurationMs },
      '🤫 BTH: Silence analyzed signal dispatched'
    );
  } catch (error) {
    log.warn({ error: String(error) }, 'silence_analyzed dispatch failed');
  }
}

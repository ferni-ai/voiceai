/**
 * Micro-expression dispatcher and BTH telemetry context types.
 *
 * Subliminal (40-150ms) avatar micro-expression flashes paired with optional
 * BTH analytics telemetry.
 *
 * @module BthMicroExpressions
 */

import { createLogger } from '../../utils/safe-logger.js';
import { getBetterThanHumanTelemetry } from '../../services/analytics/better-than-human-telemetry.js';
import { DEFAULT_EXPRESSION_INTENSITY } from '../../config/emotion-thresholds.js';
import type { SendDataMessageFn } from './luxo-expression-dispatch.js';

const log = createLogger({ module: 'EmotionEventDispatcher' });

/** Optional user context for BTH telemetry tracking. */
export interface BTHTelemetryContext {
  userId: string;
  personaId: string;
  sessionId?: string;
}

/** Micro-expression subtype for humanization_signal (duration 60-120ms). */
export type MicroExpressionSubtype = 'concern_flash' | 'delight_flash' | 'recognition';

/** Micro-expression type for quick avatar responses. */
export type MicroExpressionType =
  | 'recognition'
  | 'memory_spark'
  | 'insider'
  | 'interest_flash'
  | 'curious_lean'
  | 'curiosity'
  | 'concern_flash'
  | 'protective'
  | 'noticing'
  | 'delight_flash'
  | 'pride_flash'
  | 'warmth_pulse'
  | 'understanding'
  | 'validation'
  | 'aha_flash'
  | 'hope_holding'
  | 'steady_presence'
  | 'courage_support'
  | 'rest_permission'
  | 'transition_witness'
  | 'comeback_recognition';

/**
 * Dispatch a subliminal (40-150ms) micro-expression flash to the frontend avatar.
 */
export async function dispatchMicroExpression(
  expressionType: MicroExpressionType,
  sendDataMessage: SendDataMessageFn,
  intensity = DEFAULT_EXPRESSION_INTENSITY,
  telemetryCtx?: BTHTelemetryContext,
  durationMs?: number
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      expressionType,
      intensity,
      timestamp: Date.now(),
    };
    if (durationMs !== undefined) {
      payload.durationMs = Math.max(40, Math.min(150, durationMs));
    }

    await sendDataMessage('micro_expression', payload);

    if (durationMs !== undefined && [60, 80, 100].includes(durationMs)) {
      const subtype: MicroExpressionSubtype =
        expressionType === 'concern_flash'
          ? 'concern_flash'
          : expressionType === 'delight_flash'
            ? 'delight_flash'
            : 'recognition';
      await sendDataMessage('humanization_signal', {
        signalType: 'micro_expression',
        microExpressionSubtype: subtype,
        durationMs: Math.max(40, Math.min(150, durationMs)),
        intensity,
        timestamp: Date.now(),
      });
    }

    if (telemetryCtx) {
      const telemetry = getBetterThanHumanTelemetry();
      telemetry.trackMicroExpression(telemetryCtx.userId, telemetryCtx.personaId, expressionType);
    }

    log.debug(
      { expressionType, intensity, durationMs },
      '✨ Micro-expression dispatched to frontend'
    );
  } catch (error) {
    log.warn({ error: String(error), expressionType }, 'Micro-expression dispatch failed');
  }
}

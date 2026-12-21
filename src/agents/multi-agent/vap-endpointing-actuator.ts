/**
 * Live 50 Hz VAP + Acoustic EOT Endpointing Actuator (`RUST_VAP_PROJECTION` / `RUST_ACOUSTIC_EOT`).
 *
 * Closes the loop between Rust prosodic/VAP turn-shift predictions and LiveKit's real-time
 * `session.updateOptions({ turnHandling: { endpointing: { minDelay } } })`:
 * - Pre-silence VAP `speculativeTrigger` (`pShift >= 0.60`): drops `minDelay` to 120 ms so the
 *   pre-warmed reply commits right at voice offset instead of waiting out static silence timers.
 * - Acoustic EOT evaluation (`recommendedWaitMs`): tightens `minDelay` on falling F0 + final
 *   syllable lengthening, and extends it smoothly on trailing pre-speech inhales or AirPods
 *   `tilt_thinking` gestures.
 *
 * @module agents/multi-agent/vap-endpointing-actuator
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { AcousticEotEvaluation, VapProjectionReport } from '../../speech/turn-taking/index.js';

const log = createLogger({ module: 'VapEndpointingActuator' });

const SPECULATIVE_MIN_DELAY_MS = 80;
const MIN_ALLOWED_DELAY_MS = 60;
const MAX_ALLOWED_DELAY_MS = 1200;
const MID_THOUGHT_MAX_DELAY_MS = 1600;
const STORY_OPENER_MAX_DELAY_MS = 2200;

export interface EndpointingActuatorSession {
  agentState?: string;
  updateOptions?: (options: { turnHandling: { endpointing: { minDelay: number } } }) => void;
}

export interface VapEndpointingActuator {
  readonly onSpeculativeTurnShift: (projection: VapProjectionReport) => number | null;
  readonly onAcousticEot: (evaluation: AcousticEotEvaluation) => number | null;
  readonly restoreBaseDelay: () => void;
  readonly currentMinDelayMs: () => number;
}

function clampDelay(ms: number, maxMs = MAX_ALLOWED_DELAY_MS): number {
  return Math.round(Math.max(MIN_ALLOWED_DELAY_MS, Math.min(maxMs, ms)));
}

/**
 * Create a per-session endpointing actuator that adjusts LiveKit's live `minDelay`
 * in response to 50 Hz VAP turn-shift projections and Rust acoustic EOT evaluations.
 */
export function createVapEndpointingActuator(
  session: EndpointingActuatorSession,
  baseMinDelayMs: number,
  sessionId?: string
): VapEndpointingActuator {
  const safeBase = clampDelay(baseMinDelayMs);
  let currentDelay = safeBase;

  const applyDelay = (nextMs: number, reason: string): number | null => {
    const maxMs =
      reason === 'story_opener_hold'
        ? STORY_OPENER_MAX_DELAY_MS
        : reason === 'mid_thought_clause_hold'
          ? MID_THOUGHT_MAX_DELAY_MS
          : MAX_ALLOWED_DELAY_MS;
    const clamped = clampDelay(nextMs, maxMs);
    if (clamped === currentDelay || typeof session.updateOptions !== 'function') {
      return null;
    }
    currentDelay = clamped;
    try {
      session.updateOptions({ turnHandling: { endpointing: { minDelay: clamped } } });
      log.debug({ sessionId, minDelayMs: clamped, reason }, 'VAP_ENDPOINTING_FLOOR_UPDATED');
      return clamped;
    } catch (error) {
      log.warn({ sessionId, error: String(error) }, 'vap endpointing updateOptions failed');
      return null;
    }
  };

  return {
    onSpeculativeTurnShift(projection: VapProjectionReport): number | null {
      if (session.agentState === 'speaking') return null;
      if (!projection.speculativeTrigger) return null;
      return applyDelay(SPECULATIVE_MIN_DELAY_MS, 'vap_speculative_shift');
    },

    onAcousticEot(evaluation: AcousticEotEvaluation): number | null {
      if (session.agentState === 'speaking') return null;
      if (evaluation.endTurn) {
        return applyDelay(Math.min(evaluation.recommendedWaitMs, 180), evaluation.reason);
      }
      return applyDelay(evaluation.recommendedWaitMs, evaluation.reason);
    },

    restoreBaseDelay(): void {
      applyDelay(safeBase, 'restore_base');
    },

    currentMinDelayMs: () => currentDelay,
  };
}

/**
 * Per-Caller Endpointing Patience Calibrator.
 *
 * Calibrates ink-2 `endThreshold` (within ink's strict [0.05, 0.50] range) and
 * `pauseHold` (`silenceMs`, `leadMs`, `maxMs`) per caller so reflective speakers
 * are never cut off mid-thought and rapid conversationalists get crisp turns.
 *
 * Converges cleanly within <= 10 calls with bounded per-call drift and supports
 * instant reset back to neutral defaults.
 *
 * @module intelligence/adaptation/endpointing-calibrator
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'endpointing-calibrator' });

export interface PauseHoldPolicy {
  readonly silenceMs: number;
  readonly leadMs: number;
  readonly maxMs: number;
}

export interface EndpointingPolicy {
  readonly v: 1;
  /** Cartesia ink-2 turn-end speech probability threshold in [0.05, 0.50]. Lower = more patient. */
  readonly endThreshold: number;
  /** Pause-hold timing parameters aligned with PAUSE_HOLD_DEFAULTS. */
  readonly pauseHold: PauseHoldPolicy;
  readonly callsObserved: number;
  readonly lastDrift: number;
  readonly converged: boolean;
  readonly updatedAt: string;
  readonly resetAt?: string;
}

export interface EndpointingCallSignal {
  /** Fraction of caller turns cut off mid-thought in [0, 1]. */
  readonly prematureCutoffRate: number;
  /** Fraction of turns where the caller experienced dead-air wait friction in [0, 1]. */
  readonly longWaitFrictionRate: number;
  /** Observed mean thinking-pause length in milliseconds [100, 4000]. */
  readonly meanPauseMs: number;
  /** Barge-in rate on the call in [0, 1]. */
  readonly bargeInRate: number;
  /** Pure delayed-outcome reward score in [-1, 1]. */
  readonly delayedRewardScore: number;
}

export const ENDPOINTING_BOUNDS = Object.freeze({
  endThreshold: [0.05, 0.5] as const,
  silenceMs: [600, 2200] as const,
  leadMs: [250, 700] as const,
  maxMs: [1500, 3500] as const,
});

export const DEFAULT_ENDPOINTING_POLICY: Readonly<EndpointingPolicy> = Object.freeze({
  v: 1,
  endThreshold: 0.3,
  pauseHold: Object.freeze({ silenceMs: 1300, leadMs: 400, maxMs: 2500 }),
  callsObserved: 0,
  lastDrift: 0,
  converged: false,
  updatedAt: '1970-01-01T00:00:00.000Z',
});

const MAX_END_THRESHOLD_STEP = 0.045;
const MAX_PAUSE_SILENCE_STEP_MS = 180;
const MAX_PAUSE_LEAD_STEP_MS = 50;
const CONVERGENCE_MIN_CALLS = 5;
const CONVERGENCE_DRIFT_EPS = 0.015;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Sanitizes a persisted endpointing policy so ink-2 never receives out-of-range thresholds. */
export function sanitizeEndpointingPolicy(raw: unknown): EndpointingPolicy {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const rawHold =
    typeof obj.pauseHold === 'object' && obj.pauseHold !== null
      ? (obj.pauseHold as Record<string, unknown>)
      : {};

  const endThreshold = round4(
    clamp(
      finiteOr(obj.endThreshold, DEFAULT_ENDPOINTING_POLICY.endThreshold),
      ENDPOINTING_BOUNDS.endThreshold[0],
      ENDPOINTING_BOUNDS.endThreshold[1]
    )
  );
  const silenceMs = Math.round(
    clamp(
      finiteOr(rawHold.silenceMs, DEFAULT_ENDPOINTING_POLICY.pauseHold.silenceMs),
      ENDPOINTING_BOUNDS.silenceMs[0],
      ENDPOINTING_BOUNDS.silenceMs[1]
    )
  );
  const leadMs = Math.round(
    clamp(
      finiteOr(rawHold.leadMs, DEFAULT_ENDPOINTING_POLICY.pauseHold.leadMs),
      ENDPOINTING_BOUNDS.leadMs[0],
      ENDPOINTING_BOUNDS.leadMs[1]
    )
  );
  const maxMs = Math.max(
    silenceMs,
    Math.round(
      clamp(
        finiteOr(rawHold.maxMs, DEFAULT_ENDPOINTING_POLICY.pauseHold.maxMs),
        ENDPOINTING_BOUNDS.maxMs[0],
        ENDPOINTING_BOUNDS.maxMs[1]
      )
    )
  );
  const callsObserved = Math.max(0, Math.floor(finiteOr(obj.callsObserved, 0)));
  const lastDrift = Math.max(0, round4(finiteOr(obj.lastDrift, 0)));
  const converged = obj.converged === true;
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.length > 0
      ? obj.updatedAt
      : DEFAULT_ENDPOINTING_POLICY.updatedAt;
  const resetAt =
    typeof obj.resetAt === 'string' && obj.resetAt.length > 0 ? obj.resetAt : undefined;

  return {
    v: 1,
    endThreshold,
    pauseHold: { silenceMs, leadMs, maxMs },
    callsObserved,
    lastDrift,
    converged,
    updatedAt,
    ...(resetAt ? { resetAt } : {}),
  };
}

/**
 * Updates per-caller endpointing patience with diminishing step size and strict
 * per-call drift bounds so calibration converges cleanly within <= 10 calls.
 */
export function updateEndpointingPolicy(
  current: EndpointingPolicy,
  signal: EndpointingCallSignal,
  nowIso: string
): EndpointingPolicy {
  const safe = sanitizeEndpointingPolicy(current);
  const cutoff = clamp(finiteOr(signal.prematureCutoffRate, 0), 0, 1);
  const waitFriction = clamp(finiteOr(signal.longWaitFrictionRate, 0), 0, 1);
  const bargeIn = clamp(finiteOr(signal.bargeInRate, 0), 0, 1);
  const meanPauseMs = clamp(finiteOr(signal.meanPauseMs, 750), 100, 4000);
  const reward = clamp(finiteOr(signal.delayedRewardScore, 0), -1, 1);

  // Smooth diminishing step size: responsive in calls 1-5, settling cleanly by call 8-10.
  const decay = 1 / Math.sqrt(1 + safe.callsObserved * 0.55);
  const rewardGain = 0.65 + 0.35 * Math.max(0, reward);

  // Premature cutoffs & long thinking pauses pull target endThreshold DOWN (more patient);
  // long-wait friction pulls target endThreshold UP (more responsive).
  const patienceNeed = clamp(
    cutoff * 0.8 +
      bargeIn * 0.25 +
      clamp((meanPauseMs - 850) / 1400, -0.35, 0.5) -
      waitFriction * 0.85,
    -1,
    1
  );
  const targetEnd = clamp(
    0.3 - patienceNeed * 0.18,
    ENDPOINTING_BOUNDS.endThreshold[0],
    ENDPOINTING_BOUNDS.endThreshold[1]
  );

  const rawEndDelta = (targetEnd - safe.endThreshold) * 0.55 * decay * rewardGain;
  const endDelta = clamp(rawEndDelta, -MAX_END_THRESHOLD_STEP, MAX_END_THRESHOLD_STEP);
  const nextEnd = round4(
    clamp(
      safe.endThreshold + endDelta,
      ENDPOINTING_BOUNDS.endThreshold[0],
      ENDPOINTING_BOUNDS.endThreshold[1]
    )
  );

  const targetSilenceMs = clamp(
    1300 + patienceNeed * 650,
    ENDPOINTING_BOUNDS.silenceMs[0],
    ENDPOINTING_BOUNDS.silenceMs[1]
  );
  const rawSilenceDelta = (targetSilenceMs - safe.pauseHold.silenceMs) * 0.55 * decay * rewardGain;
  const silenceDelta = clamp(
    rawSilenceDelta,
    -MAX_PAUSE_SILENCE_STEP_MS,
    MAX_PAUSE_SILENCE_STEP_MS
  );
  const nextSilenceMs = Math.round(
    clamp(
      safe.pauseHold.silenceMs + silenceDelta,
      ENDPOINTING_BOUNDS.silenceMs[0],
      ENDPOINTING_BOUNDS.silenceMs[1]
    )
  );

  const targetLeadMs = clamp(
    400 - patienceNeed * 110,
    ENDPOINTING_BOUNDS.leadMs[0],
    ENDPOINTING_BOUNDS.leadMs[1]
  );
  const leadDelta = clamp(
    (targetLeadMs - safe.pauseHold.leadMs) * 0.5 * decay,
    -MAX_PAUSE_LEAD_STEP_MS,
    MAX_PAUSE_LEAD_STEP_MS
  );
  const nextLeadMs = Math.round(
    clamp(
      safe.pauseHold.leadMs + leadDelta,
      ENDPOINTING_BOUNDS.leadMs[0],
      ENDPOINTING_BOUNDS.leadMs[1]
    )
  );

  const nextMaxMs = Math.max(
    nextSilenceMs,
    Math.round(
      clamp(nextSilenceMs + 1100, ENDPOINTING_BOUNDS.maxMs[0], ENDPOINTING_BOUNDS.maxMs[1])
    )
  );

  const normalizedDrift = round4(
    Math.max(
      Math.abs(nextEnd - safe.endThreshold) / 0.45,
      Math.abs(nextSilenceMs - safe.pauseHold.silenceMs) / 1600
    )
  );
  const callsObserved = safe.callsObserved + 1;
  const converged =
    callsObserved >= CONVERGENCE_MIN_CALLS && normalizedDrift <= CONVERGENCE_DRIFT_EPS;

  log.info(
    {
      callsObserved,
      endThreshold: nextEnd,
      silenceMs: nextSilenceMs,
      normalizedDrift,
      converged,
    },
    'Updated per-caller endpointing policy'
  );

  return {
    v: 1,
    endThreshold: nextEnd,
    pauseHold: { silenceMs: nextSilenceMs, leadMs: nextLeadMs, maxMs: nextMaxMs },
    callsObserved,
    lastDrift: normalizedDrift,
    converged,
    updatedAt: nowIso,
  };
}

/** Instantly resets a caller's endpointing policy back to neutral defaults. */
export function resetEndpointingPolicy(nowIso: string): EndpointingPolicy {
  log.info({ reset: true }, 'Reset per-caller endpointing policy to neutral defaults');
  return {
    ...DEFAULT_ENDPOINTING_POLICY,
    pauseHold: { ...DEFAULT_ENDPOINTING_POLICY.pauseHold },
    updatedAt: nowIso,
    resetAt: nowIso,
  };
}

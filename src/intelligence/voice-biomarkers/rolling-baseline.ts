/**
 * 30-Day Rolling Per-Caller Vocal Baseline (EWMA + Time-Decay)
 *
 * Maintains a pure, caller-relative acoustic baseline with exponential
 * time-decay across a 30-day rolling window and smooth confidence weighting
 * so short (<1.5s) turns contribute gently without distorting the baseline.
 *
 * Logs ONLY non-PII numeric telemetry (zero userId, name, email, phone, or text).
 *
 * @module intelligence/voice-biomarkers/rolling-baseline
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { VocalBaselineSnapshot, VocalBiomarkerObservation } from './types.js';

const log = createLogger({ module: 'VocalBaseline' });

export const ROLLING_BASELINE_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;
const ROLLING_WINDOW_MS = ROLLING_BASELINE_WINDOW_DAYS * DAY_MS;
/** Half-life of 15 days gives a smooth 30-day rolling memory. */
const HALF_LIFE_MS = 15 * DAY_MS;
const BASE_EWMA_ALPHA = 0.2;
const MIN_VOICED_MS = 400;
const FULL_CONFIDENCE_VOICED_MS = 1500;
const MIN_CONFIDENCE = 0.25;

const baselineCache = new Map<string, VocalBaselineSnapshot>();
const erasedUsers = new Set<string>();

/** Convert fundamental frequency (Hz) to semitones relative to 100 Hz. */
export function hzToSemitones(hz: number): number {
  const clamped = Math.max(50, Math.min(600, hz));
  return 12 * Math.log2(clamped / 100);
}

/** Smooth turn confidence scale in [0.25, 1.0] for voicedMs in [400, 1500+]. */
export function observationConfidence(voicedMs: number): number {
  if (!Number.isFinite(voicedMs) || voicedMs < MIN_VOICED_MS) return 0;
  if (voicedMs >= FULL_CONFIDENCE_VOICED_MS) return 1;
  const ratio = (voicedMs - MIN_VOICED_MS) / (FULL_CONFIDENCE_VOICED_MS - MIN_VOICED_MS);
  return MIN_CONFIDENCE + (1 - MIN_CONFIDENCE) * ratio;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function ewma(prev: number, next: number, alpha: number): number {
  return prev + alpha * (next - prev);
}

/** Create an initial rolling baseline snapshot from a single voiced observation. */
function createInitialBaseline(obs: VocalBiomarkerObservation): VocalBaselineSnapshot {
  const pitchSt = hzToSemitones(finiteOr(obs.pitchHz, 150));
  const energyDb = finiteOr(obs.energyDb, -24);
  const rate =
    typeof obs.speechRateWps === 'number' &&
    Number.isFinite(obs.speechRateWps) &&
    obs.speechRateWps > 0
      ? obs.speechRateWps
      : null;

  return {
    schemaVersion: 1,
    pitchSt,
    energyDb,
    speechRateWps: rate,
    jitter: Math.max(0, Math.min(1, finiteOr(obs.jitter, 0.01))),
    shimmer: Math.max(0, Math.min(1, finiteOr(obs.shimmer, 0.03))),
    breathiness: Math.max(0, Math.min(1, finiteOr(obs.breathiness, 0.1))),
    hnrDb: Math.max(-5, Math.min(40, finiteOr(obs.hnrDb, 16))),
    spectralTiltDb: Math.max(-40, Math.min(40, finiteOr(obs.spectralTiltDb, 0))),
    sampleCount: 1,
    windowDays: ROLLING_BASELINE_WINDOW_DAYS,
    updatedAtMs: obs.timestampMs,
    createdAtMs: obs.timestampMs,
  };
}

/**
 * Fold a new voiced observation into the 30-day rolling EWMA baseline.
 *
 * - Observations with <400ms voiced speech leave the existing baseline unchanged.
 * - Observations >30 days after the previous update roll forward cleanly as a fresh window.
 * - Intermediate time gaps decay the old baseline's inertia with a 15-day half-life.
 */
export function updateRollingBaseline(
  existing: VocalBaselineSnapshot | null,
  obs: VocalBiomarkerObservation
): VocalBaselineSnapshot | null {
  const confidence = observationConfidence(obs.voicedMs);
  if (confidence <= 0) return existing;

  const incoming = createInitialBaseline(obs);
  if (!existing) {
    log.debug(
      { sampleCount: 1, windowDays: ROLLING_BASELINE_WINDOW_DAYS, confidence },
      'Initialized caller vocal baseline'
    );
    return incoming;
  }

  const elapsedMs = Math.max(0, obs.timestampMs - existing.updatedAtMs);
  if (elapsedMs > ROLLING_WINDOW_MS) {
    log.debug(
      { sampleCount: 1, windowDays: ROLLING_BASELINE_WINDOW_DAYS },
      'Reset expired 30-day vocal baseline window'
    );
    return incoming;
  }

  // Time-decayed retention: older baselines adapt faster to recent voice changes.
  const retention = Math.pow(0.5, elapsedMs / HALF_LIFE_MS);
  const ageBoostedAlpha = 1 - (1 - BASE_EWMA_ALPHA) * retention;
  const alpha = Math.max(0.05, Math.min(0.85, ageBoostedAlpha * confidence));

  const nextRate =
    incoming.speechRateWps === null
      ? existing.speechRateWps
      : existing.speechRateWps === null
        ? incoming.speechRateWps
        : ewma(existing.speechRateWps, incoming.speechRateWps, alpha);

  const nextCount = existing.sampleCount + 1;
  const updated: VocalBaselineSnapshot = {
    schemaVersion: 1,
    pitchSt: ewma(existing.pitchSt, incoming.pitchSt, alpha),
    energyDb: ewma(existing.energyDb, incoming.energyDb, alpha),
    speechRateWps: nextRate,
    jitter: ewma(existing.jitter, incoming.jitter, alpha),
    shimmer: ewma(existing.shimmer, incoming.shimmer, alpha),
    breathiness: ewma(existing.breathiness, incoming.breathiness, alpha),
    hnrDb: ewma(existing.hnrDb, incoming.hnrDb, alpha),
    spectralTiltDb: ewma(existing.spectralTiltDb, incoming.spectralTiltDb, alpha),
    sampleCount: nextCount,
    windowDays: ROLLING_BASELINE_WINDOW_DAYS,
    updatedAtMs: Math.max(existing.updatedAtMs, obs.timestampMs),
    createdAtMs: existing.createdAtMs,
  };

  log.debug(
    { sampleCount: nextCount, windowDays: ROLLING_BASELINE_WINDOW_DAYS, confidence },
    'Updated rolling vocal baseline'
  );
  return updated;
}

/** Read cached baseline for a caller, or undefined if absent/erased. */
export function getCachedVocalBaseline(userId: string): VocalBaselineSnapshot | undefined {
  if (erasedUsers.has(userId)) return undefined;
  return baselineCache.get(userId);
}

/** Store a caller's baseline in the in-memory session cache (refused after erasure). */
export function cacheVocalBaseline(userId: string, snapshot: VocalBaselineSnapshot): void {
  if (erasedUsers.has(userId)) return;
  baselineCache.set(userId, snapshot);
}

/** Evict a caller's cached vocal baseline and optionally mark erased to prevent live-session resurrection. */
export function clearCachedVocalBaseline(userId: string, markErased = true): void {
  baselineCache.delete(userId);
  if (markErased) {
    erasedUsers.add(userId);
  } else {
    erasedUsers.delete(userId);
  }
  log.debug({ remainingCached: baselineCache.size }, 'Cleared cached vocal baseline');
}

/** Check whether a caller's vocal baseline has been marked erased in this process. */
export function isVocalBaselineErased(userId: string): boolean {
  return erasedUsers.has(userId);
}

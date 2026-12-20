/**
 * Per-User Personal Vocal Baseline Deltas (`PERSONAL_VOCAL_BASELINE`, off by default).
 *
 * Builds directly on the single per-caller rolling baseline store
 * (`intelligence/voice-biomarkers/rolling-baseline.ts`, which is cleared and blocked by
 * `eraseVocalBaselineForUser` on GDPR account erasure) so `AudioProsodySubtextTracker`
 * detects shifts relative to *this* caller's own voice rather than fixed population constants:
 * - Catches energy/pace drops in naturally energetic speakers that population floors miss.
 * - Avoids false-positive fatigue reads on naturally soft-spoken callers.
 * - Zero separate store, zero raw audio persistence, zero writes after erasure or on distressed/guest turns.
 *
 * @module agents/multi-agent/personal-vocal-baseline
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  cacheVocalBaseline,
  getCachedVocalBaseline,
  isVocalBaselineErased,
  updateRollingBaseline,
  type VocalBaselineSnapshot,
} from '../../intelligence/voice-biomarkers/index.js';

function personalVocalBaselineOn(env: Env = process.env): boolean {
  return flagOn('PERSONAL_VOCAL_BASELINE', env);
}

interface VocalTurnScalars {
  readonly energyDb: number;
  readonly speechRateWps: number;
  readonly glottalCreak: number;
}

export interface PersonalBaselineDelta {
  readonly calibrated: boolean;
  readonly baseline: VocalBaselineSnapshot;
  readonly deltaEnergyDb: number;
  readonly speechRateRatio: number;
  readonly deltaCreak: number;
  readonly personalEnergyDrop: boolean;
  readonly personalSlowdown: boolean;
  readonly personalCreakRise: boolean;
  readonly isNaturallySoft: boolean;
}

const MIN_CALIBRATED_TURNS = 3;
const ENERGY_DROP_DB = -5;
const SLOWDOWN_RATIO = 0.78;
const CREAK_RISE_DELTA = 0.16;
const NATURALLY_SOFT_DB = -25;
const TURN_VOICED_MS = 2000;
const DEFAULT_PITCH_HZ = 150;

function isValidScalars(s: VocalTurnScalars): boolean {
  return (
    Number.isFinite(s.energyDb) &&
    Number.isFinite(s.speechRateWps) &&
    Number.isFinite(s.glottalCreak) &&
    s.energyDb > -80 &&
    s.energyDb <= 0
  );
}

/**
 * Compare one turn's acoustic scalars against the caller's rolling baseline snapshot
 * without mutating it. Returns `null` when flag is off, user is erased, or uncalibrated.
 */
export function evaluatePersonalVocalDelta(
  userId: string | undefined,
  sample: VocalTurnScalars,
  env: Env = process.env
): PersonalBaselineDelta | null {
  if (!personalVocalBaselineOn(env) || !userId || !isValidScalars(sample)) return null;
  const baseline = getCachedVocalBaseline(userId);
  if (!baseline || baseline.sampleCount < MIN_CALIBRATED_TURNS) return null;

  const deltaEnergyDb = Math.round((sample.energyDb - baseline.energyDb) * 10) / 10;
  const baseRate = baseline.speechRateWps ?? 0;
  const speechRateRatio =
    baseRate > 0.5 && sample.speechRateWps > 0
      ? Math.round((sample.speechRateWps / baseRate) * 100) / 100
      : 1;
  const deltaCreak = Math.round((sample.glottalCreak - baseline.breathiness) * 100) / 100;

  return {
    calibrated: true,
    baseline,
    deltaEnergyDb,
    speechRateRatio,
    deltaCreak,
    personalEnergyDrop: deltaEnergyDb <= ENERGY_DROP_DB,
    personalSlowdown: speechRateRatio <= SLOWDOWN_RATIO,
    personalCreakRise: deltaCreak >= CREAK_RISE_DELTA,
    isNaturallySoft: baseline.energyDb <= NATURALLY_SOFT_DB,
  };
}

/**
 * Fold a clean owner turn into the shared rolling vocal baseline cache.
 * No-op when `PERSONAL_VOCAL_BASELINE` is off, `skipUpdate` is true, or user is erased.
 */
export function updatePersonalVocalBaseline(
  userId: string | undefined,
  sample: VocalTurnScalars,
  skipUpdate: boolean,
  env: Env = process.env,
  nowMs: number = Date.now()
): void {
  if (
    !personalVocalBaselineOn(env) ||
    !userId ||
    skipUpdate ||
    !isValidScalars(sample) ||
    isVocalBaselineErased(userId)
  ) {
    return;
  }
  const existing = getCachedVocalBaseline(userId) ?? null;
  const updated = updateRollingBaseline(existing, {
    timestampMs: nowMs,
    voicedMs: TURN_VOICED_MS,
    pitchHz: DEFAULT_PITCH_HZ,
    energyDb: sample.energyDb,
    speechRateWps: sample.speechRateWps > 0 ? sample.speechRateWps : undefined,
    jitter: existing?.jitter ?? 0.01,
    shimmer: existing?.shimmer ?? 0.03,
    breathiness: Math.max(0, Math.min(1, sample.glottalCreak)),
  });
  if (updated) cacheVocalBaseline(userId, updated);
}

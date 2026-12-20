/**
 * Per-User Rolling Personal Vocal Baseline (`PERSONAL_VOCAL_BASELINE`, off by default).
 *
 * Calibrates rolling EMA acoustic scalars (energy dBFS, speech rate, glottal creak)
 * per caller across clean turns so `AudioProsodySubtextTracker` detects shifts relative
 * to *this* caller's own normal voice rather than fixed population constants:
 * - Catches energy/pace drops in naturally energetic speakers that population floors miss.
 * - Avoids false-positive fatigue reads on naturally soft-spoken or slow-paced callers.
 * - Retains only numeric scalars in a bounded LRU map (never raw audio) and never folds
 *   guarded, crying, or depleted turns into the healthy baseline.
 *
 * @module agents/multi-agent/personal-vocal-baseline
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function personalVocalBaselineOn(env: Env = process.env): boolean {
  return flagOn('PERSONAL_VOCAL_BASELINE', env);
}

export interface VocalTurnScalars {
  readonly energyDb: number;
  readonly speechRateWps: number;
  readonly glottalCreak: number;
}

export interface PersonalVocalBaseline {
  readonly energyDb: number;
  readonly speechRateWps: number;
  readonly glottalCreak: number;
  readonly calibratedTurns: number;
}

export interface PersonalBaselineDelta {
  readonly calibrated: boolean;
  readonly baseline: PersonalVocalBaseline;
  readonly deltaEnergyDb: number;
  readonly speechRateRatio: number;
  readonly deltaCreak: number;
  readonly personalEnergyDrop: boolean;
  readonly personalSlowdown: boolean;
  readonly personalCreakRise: boolean;
  readonly isNaturallySoft: boolean;
}

const MIN_CALIBRATED_TURNS = 3;
const EMA_ALPHA = 0.25;
const MAX_TRACKED_USERS = 256;
const ENERGY_DROP_DB = -5;
const SLOWDOWN_RATIO = 0.78;
const CREAK_RISE_DELTA = 0.16;
const NATURALLY_SOFT_DB = -25;

const baselinesByUser = new Map<string, PersonalVocalBaseline>();

function isValidScalars(s: VocalTurnScalars): boolean {
  return (
    Number.isFinite(s.energyDb) &&
    Number.isFinite(s.speechRateWps) &&
    Number.isFinite(s.glottalCreak) &&
    s.energyDb > -80 &&
    s.energyDb <= 0
  );
}

function setBounded(userId: string, baseline: PersonalVocalBaseline): void {
  if (baselinesByUser.has(userId)) {
    baselinesByUser.delete(userId);
  } else if (baselinesByUser.size >= MAX_TRACKED_USERS) {
    const oldest = baselinesByUser.keys().next().value;
    if (oldest !== undefined) baselinesByUser.delete(oldest);
  }
  baselinesByUser.set(userId, baseline);
}

/**
 * Compare one turn's acoustic scalars against the caller's rolling personal baseline
 * (without mutating the baseline yet). Returns `null` when flag is off or user is uncalibrated.
 */
export function evaluatePersonalVocalDelta(
  userId: string | undefined,
  sample: VocalTurnScalars,
  env: Env = process.env
): PersonalBaselineDelta | null {
  if (!personalVocalBaselineOn(env) || !userId || !isValidScalars(sample)) return null;
  const baseline = baselinesByUser.get(userId);
  if (!baseline || baseline.calibratedTurns < MIN_CALIBRATED_TURNS) return null;

  const deltaEnergyDb = Math.round((sample.energyDb - baseline.energyDb) * 10) / 10;
  const speechRateRatio =
    baseline.speechRateWps > 0.5 && sample.speechRateWps > 0
      ? Math.round((sample.speechRateWps / baseline.speechRateWps) * 100) / 100
      : 1;
  const deltaCreak = Math.round((sample.glottalCreak - baseline.glottalCreak) * 100) / 100;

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
 * Fold a clean, non-distressed turn into the caller's rolling personal vocal baseline EMA.
 * No-op when `PERSONAL_VOCAL_BASELINE` is off or `skipUpdate` is true.
 */
export function updatePersonalVocalBaseline(
  userId: string | undefined,
  sample: VocalTurnScalars,
  skipUpdate: boolean,
  env: Env = process.env
): PersonalVocalBaseline | null {
  if (!personalVocalBaselineOn(env) || !userId || skipUpdate || !isValidScalars(sample)) {
    return null;
  }
  const prev = baselinesByUser.get(userId);
  const next: PersonalVocalBaseline = prev
    ? {
        energyDb: prev.energyDb * (1 - EMA_ALPHA) + sample.energyDb * EMA_ALPHA,
        speechRateWps:
          sample.speechRateWps > 0
            ? prev.speechRateWps * (1 - EMA_ALPHA) + sample.speechRateWps * EMA_ALPHA
            : prev.speechRateWps,
        glottalCreak: prev.glottalCreak * (1 - EMA_ALPHA) + sample.glottalCreak * EMA_ALPHA,
        calibratedTurns: prev.calibratedTurns + 1,
      }
    : {
        energyDb: sample.energyDb,
        speechRateWps: sample.speechRateWps,
        glottalCreak: sample.glottalCreak,
        calibratedTurns: 1,
      };
  setBounded(userId, next);
  return next;
}

export function getPersonalVocalBaseline(userId: string): PersonalVocalBaseline | null {
  return baselinesByUser.get(userId) ?? null;
}

export function clearPersonalVocalBaseline(userId?: string): void {
  if (userId) baselinesByUser.delete(userId);
  else baselinesByUser.clear();
}

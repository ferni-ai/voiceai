/**
 * Per-User Personal Vocal Baseline Deltas (`PERSONAL_VOCAL_BASELINE`, off by default).
 *
 * Strictly read-only consumer of the single per-caller rolling baseline cache
 * (`intelligence/voice-biomarkers/rolling-baseline.ts`, populated by the voice-biomarkers
 * sidecar from real acoustic measurements and cleared/blocked by `eraseVocalBaselineForUser`
 * on GDPR account erasure).
 *
 * Compares only the two matching scalar dimensions (`energyDb` and speech rate, converting
 * Rust `callerSpeechRate` in syllables/sec to words/sec via the shared `SYLLABLES_PER_WORD`
 * constant also used by `background-voice-emotion.ts`) so `AudioProsodySubtextTracker`
 * detects shifts relative to *this* caller's own voice:
 * - Catches energy/pace drops in naturally energetic speakers that population floors miss.
 * - Avoids false-positive fatigue or guarded-delivery reads on naturally soft-spoken callers.
 * - Never writes to or mutates the shared rolling baseline cache (`pitchSt`, `breathiness`,
 *   `jitter`, `shimmer`, and `sampleCount` are untouched).
 *
 * @module agents/multi-agent/personal-vocal-baseline
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  getCachedVocalBaseline,
  type VocalBaselineSnapshot,
} from '../../intelligence/voice-biomarkers/index.js';

/** Shared syllables-per-word conversion between syl/s (Rust/prosody) and wps (rolling baseline). */
export const SYLLABLES_PER_WORD = 1.5;

function personalVocalBaselineOn(env: Env = process.env): boolean {
  return flagOn('PERSONAL_VOCAL_BASELINE', env);
}

interface VocalTurnScalars {
  readonly energyDb: number;
  /** Caller speech rate in syllables/sec (as emitted by Rust entrainment `callerSpeechRate`). */
  readonly speechRateSps: number;
}

export interface PersonalBaselineDelta {
  readonly calibrated: boolean;
  readonly baseline: VocalBaselineSnapshot;
  readonly deltaEnergyDb: number;
  readonly speechRateRatio: number;
  readonly personalEnergyDrop: boolean;
  readonly personalSlowdown: boolean;
  readonly isNaturallySoft: boolean;
}

const MIN_CALIBRATED_TURNS = 3;
const ENERGY_DROP_DB = -5;
const SLOWDOWN_RATIO = 0.78;
const NATURALLY_SOFT_DB = -25;

function isValidScalars(s: VocalTurnScalars): boolean {
  return (
    Number.isFinite(s.energyDb) &&
    Number.isFinite(s.speechRateSps) &&
    s.energyDb > -80 &&
    s.energyDb <= 0
  );
}

/**
 * Read-only comparison of one turn's `energyDb` and `speechRateSps` (converted to wps via
 * `SYLLABLES_PER_WORD`) against the caller's rolling biomarker baseline.
 * Returns `null` when flag is off, user is erased, or uncalibrated.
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
  const baseRateWps = baseline.speechRateWps ?? 0;
  const liveRateWps = sample.speechRateSps > 0 ? sample.speechRateSps / SYLLABLES_PER_WORD : 0;
  const speechRateRatio =
    baseRateWps > 0.5 && liveRateWps > 0 ? Math.round((liveRateWps / baseRateWps) * 100) / 100 : 1;

  return {
    calibrated: true,
    baseline,
    deltaEnergyDb,
    speechRateRatio,
    personalEnergyDrop: deltaEnergyDb <= ENERGY_DROP_DB,
    personalSlowdown: speechRateRatio <= SLOWDOWN_RATIO,
    isNaturallySoft: baseline.energyDb <= NATURALLY_SOFT_DB,
  };
}

/**
 * Caller-Relative Vocal Biomarker Delta Scoring
 *
 * Computes bounded [0, 1] acoustic deltas strictly relative to the caller's
 * own 30-day rolling baseline. Never emits clinical diagnoses.
 *
 * @module intelligence/voice-biomarkers/deltas
 */

import type { ParalinguisticEventKind } from '../../speech/audio-prosody/index.js';
import { hzToSemitones } from './rolling-baseline.js';
import type {
  VocalBaselineSnapshot,
  VocalBiomarkerDeltas,
  VocalBiomarkerObservation,
} from './types.js';

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function mean(values: readonly number[], fallback: number): number {
  if (values.length === 0) return fallback;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function positiveDelta(value: number, scale: number): number {
  return clamp01(Math.max(0, value) / scale);
}

/**
 * Compute all 7 privacy-scoped relative biomarker deltas for an active 5-15s window.
 */
export function computeBiomarkerDeltas(
  windowObs: readonly VocalBiomarkerObservation[],
  baseline: VocalBaselineSnapshot,
  events: readonly ParalinguisticEventKind[]
): VocalBiomarkerDeltas {
  const pitchSt = mean(
    windowObs.map((o) => hzToSemitones(o.pitchHz)),
    baseline.pitchSt
  );
  const energyDb = mean(
    windowObs.map((o) => o.energyDb),
    baseline.energyDb
  );
  const jitter = mean(
    windowObs.map((o) => o.jitter),
    baseline.jitter
  );
  const shimmer = mean(
    windowObs.map((o) => o.shimmer),
    baseline.shimmer
  );
  const breathiness = mean(
    windowObs.map((o) => o.breathiness),
    baseline.breathiness
  );
  const hnrValues = windowObs.flatMap((o) => (typeof o.hnrDb === 'number' ? [o.hnrDb] : []));
  const hnrDb = mean(hnrValues, baseline.hnrDb);
  const tremorValues = windowObs.flatMap((o) =>
    typeof o.f0TremorDepth === 'number' ? [o.f0TremorDepth] : []
  );
  const tremorDepth = mean(tremorValues, 0);
  const tiltValues = windowObs.flatMap((o) =>
    typeof o.spectralTiltDb === 'number' ? [o.spectralTiltDb] : []
  );
  const spectralTiltDb = mean(tiltValues, baseline.spectralTiltDb);
  const rateValues = windowObs.flatMap((o) =>
    typeof o.speechRateWps === 'number' && o.speechRateWps > 0 ? [o.speechRateWps] : []
  );
  const baseRate = baseline.speechRateWps ?? (rateValues.length > 0 ? mean(rateValues, 3) : 3);
  const rateWps = mean(rateValues, baseRate);

  const dPitchSt = pitchSt - baseline.pitchSt;
  const dEnergyDb = energyDb - baseline.energyDb;
  const dRateRatio = baseRate > 0 ? (rateWps - baseRate) / baseRate : 0;
  const dJitter = jitter - baseline.jitter;
  const dShimmer = shimmer - baseline.shimmer;
  const dBreathiness = breathiness - baseline.breathiness;
  const dHnrDrop = baseline.hnrDb - hnrDb;
  const dTiltDrop = baseline.spectralTiltDb - spectralTiltDb;

  const hasSigh = events.includes('sigh') ? 1 : 0;
  const hasCrackOrSob = events.includes('voice_crack_or_sob') ? 1 : 0;
  const hasNervousLaugh = events.includes('nervous_laugh') ? 1 : 0;

  const mentalStrain = clamp01(
    0.35 * positiveDelta(dJitter, 0.05) +
      0.3 * positiveDelta(dShimmer, 0.1) +
      0.2 * positiveDelta(dHnrDrop, 8) +
      0.15 * positiveDelta(Math.abs(dPitchSt), 4)
  );

  const distress = clamp01(
    0.3 * positiveDelta(tremorDepth, 0.08) +
      0.25 * positiveDelta(dJitter, 0.05) +
      0.2 * positiveDelta(dShimmer, 0.1) +
      0.2 * hasCrackOrSob +
      0.05 * hasSigh
  );

  const stress = clamp01(
    0.25 * positiveDelta(dPitchSt, 4) +
      0.25 * positiveDelta(dRateRatio, 0.4) +
      0.25 * positiveDelta(dJitter, 0.05) +
      0.15 * positiveDelta(dEnergyDb, 8) +
      0.1 * hasNervousLaugh
  );

  const exhaustion = clamp01(
    0.3 * positiveDelta(-dEnergyDb, 8) +
      0.25 * positiveDelta(-dRateRatio, 0.35) +
      0.2 * positiveDelta(dBreathiness, 0.3) +
      0.15 * positiveDelta(-dPitchSt, 4) +
      0.1 * hasSigh
  );

  const sleepPropensity = clamp01(
    0.3 * positiveDelta(-dEnergyDb, 9) +
      0.25 * positiveDelta(-dRateRatio, 0.4) +
      0.25 * positiveDelta(dTiltDrop, 8) +
      0.2 * positiveDelta(dBreathiness, 0.35)
  );

  const lowSelfEsteem = clamp01(
    0.35 * positiveDelta(-dEnergyDb, 8) +
      0.25 * positiveDelta(-dPitchSt, 4) +
      0.2 * positiveDelta(dBreathiness, 0.3) +
      0.1 * hasNervousLaugh +
      0.1 * hasSigh
  );

  const textValences = windowObs.flatMap((o) =>
    typeof o.textValence === 'number' && Number.isFinite(o.textValence) ? [o.textValence] : []
  );
  const vocalValences = windowObs.flatMap((o) =>
    typeof o.vocalValence === 'number' && Number.isFinite(o.vocalValence) ? [o.vocalValence] : []
  );
  let prosodyTextDivergence = 0;
  if (textValences.length > 0) {
    const textVal = mean(textValences, 0);
    const vocalVal =
      vocalValences.length > 0
        ? mean(vocalValences, 0)
        : clamp01(1 - Math.max(distress, exhaustion, mentalStrain)) * 2 - 1;
    prosodyTextDivergence = clamp01(Math.abs(textVal - vocalVal) / 1.5);
  }

  return {
    mentalStrain,
    distress,
    stress,
    exhaustion,
    sleepPropensity,
    lowSelfEsteem,
    prosodyTextDivergence,
  };
}

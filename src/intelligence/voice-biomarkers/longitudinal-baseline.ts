/**
 * Longitudinal Acoustic Memory (`LONGITUDINAL_ACOUSTIC_MEMORY`, off by default).
 *
 * Compares the first ~4 seconds of a new call against the caller's anonymized 30-day
 * numeric `VocalBaselineSnapshot` (pure acoustic scalars — never raw audio, never clinical
 * diagnoses!) so Ferni can gently settle into the right vocal register from Turn 1
 * without ever announcing "my sensors detect fatigue."
 *
 * @module intelligence/voice-biomarkers/longitudinal-baseline
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { VocalBaselineSnapshot, VocalBiomarkerObservation } from './types.js';

export function longitudinalAcousticMemoryOn(env: Env = process.env): boolean {
  return flagOn('LONGITUDINAL_ACOUSTIC_MEMORY', env);
}

export type OpeningVocalState =
  'baseline_normal' | 'flat_or_fatigued' | 'strained_or_tense' | 'elevated_or_wired';

export interface OpeningVocalRead {
  readonly state: OpeningVocalState;
  readonly confidence: number;
  readonly observedVoicedMs: number;
  readonly baselineSamples: number;
  /** Relative shifts vs caller's 30-day rolling baseline */
  readonly deltaPitchSt: number;
  readonly deltaEnergyDb: number;
  readonly deltaBreathiness: number;
  readonly deltaJitter: number;
  readonly deltaSpeechRateRatio: number;
  /** Gentle, non-clinical vocal register targets for ExpressiveTtsDirective */
  readonly tempoScale: number;
  readonly gainTrimDb: number;
  readonly warmthShelfDb: number;
  readonly emotionHint: 'neutral' | 'calm' | 'sympathetic' | 'curious';
  /** Subtle non-clinical tone note for Turn 1 (never mentions sensors/biomarkers) */
  readonly gentleOpeningNote: string | null;
}

const MIN_BASELINE_SAMPLES = 10;
const MIN_OPENING_VOICED_MS = 1200;

function hzToSemitones(hz: number): number {
  const safe = Math.max(50, Math.min(600, hz));
  return 12 * Math.log2(safe / 100);
}

function mean(values: readonly number[], fallback: number): number {
  if (values.length === 0) return fallback;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

function neutralRead(observedVoicedMs: number, baselineSamples: number): OpeningVocalRead {
  return {
    state: 'baseline_normal',
    confidence: 0,
    observedVoicedMs,
    baselineSamples,
    deltaPitchSt: 0,
    deltaEnergyDb: 0,
    deltaBreathiness: 0,
    deltaJitter: 0,
    deltaSpeechRateRatio: 1,
    tempoScale: 1,
    gainTrimDb: 0,
    warmthShelfDb: 0,
    emotionHint: 'neutral',
    gentleOpeningNote: null,
  };
}

interface OpeningDeltas {
  readonly deltaPitchSt: number;
  readonly deltaEnergyDb: number;
  readonly deltaBreathiness: number;
  readonly deltaJitter: number;
  readonly deltaSpeechRateRatio: number;
}

interface StateReadTemplate {
  readonly state: OpeningVocalState;
  readonly tempoScale: number;
  readonly gainTrimDb: number;
  readonly warmthShelfDb: number;
  readonly emotionHint: OpeningVocalRead['emotionHint'];
  readonly gentleOpeningNote: string | null;
}

const STATE_TEMPLATES: Record<OpeningVocalState, StateReadTemplate> = {
  flat_or_fatigued: {
    state: 'flat_or_fatigued',
    tempoScale: 0.94,
    gainTrimDb: -2.0,
    warmthShelfDb: 2.2,
    emotionHint: 'sympathetic',
    gentleOpeningNote: 'Keep your opening unhurried, warm, and low-pressure.',
  },
  strained_or_tense: {
    state: 'strained_or_tense',
    tempoScale: 0.95,
    gainTrimDb: -1.2,
    warmthShelfDb: 1.8,
    emotionHint: 'calm',
    gentleOpeningNote: 'Keep your opening steady, grounded, and spacious.',
  },
  elevated_or_wired: {
    state: 'elevated_or_wired',
    tempoScale: 1.04,
    gainTrimDb: 0.8,
    warmthShelfDb: 0.0,
    emotionHint: 'curious',
    gentleOpeningNote: 'Match a bright, attentive opening pace.',
  },
  baseline_normal: {
    state: 'baseline_normal',
    tempoScale: 1.0,
    gainTrimDb: 0.0,
    warmthShelfDb: 0.0,
    emotionHint: 'neutral',
    gentleOpeningNote: null,
  },
};

function computeOpeningDeltas(
  observations: readonly VocalBiomarkerObservation[],
  baseline: VocalBaselineSnapshot
): OpeningDeltas {
  const pitchSt = mean(
    observations
      .filter((o) => o.pitchHz >= 55 && o.pitchHz <= 500)
      .map((o) => hzToSemitones(o.pitchHz)),
    baseline.pitchSt
  );
  const energyDb = mean(
    observations.map((o) => o.energyDb),
    baseline.energyDb
  );
  const breathiness = mean(
    observations.map((o) => o.breathiness),
    baseline.breathiness
  );
  const jitter = mean(
    observations.map((o) => o.jitter),
    baseline.jitter
  );
  const rates = observations
    .map((o) => o.speechRateWps)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0.5);
  const baselineRate = baseline.speechRateWps;
  const speechRateRatio =
    typeof baselineRate === 'number' && baselineRate > 0.5 && rates.length > 0
      ? mean(rates, baselineRate) / baselineRate
      : 1.0;

  return {
    deltaPitchSt: round3(pitchSt - baseline.pitchSt),
    deltaEnergyDb: round3(energyDb - baseline.energyDb),
    deltaBreathiness: round3(breathiness - baseline.breathiness),
    deltaJitter: round3(jitter - baseline.jitter),
    deltaSpeechRateRatio: round3(speechRateRatio),
  };
}

function scoreFatigue(d: OpeningDeltas): number {
  return (
    (d.deltaPitchSt <= -1.4 ? 0.35 : 0) +
    (d.deltaEnergyDb <= -4.0 ? 0.35 : 0) +
    (d.deltaBreathiness >= 0.16 ? 0.25 : 0) +
    (d.deltaSpeechRateRatio <= 0.85 ? 0.3 : 0)
  );
}

function scoreStrain(d: OpeningDeltas): number {
  return (
    (d.deltaJitter >= 0.018 ? 0.45 : 0) +
    (d.deltaBreathiness >= 0.14 && d.deltaEnergyDb > -2 ? 0.25 : 0) +
    (d.deltaPitchSt >= 1.8 && d.deltaJitter >= 0.012 ? 0.35 : 0)
  );
}

function scoreWired(d: OpeningDeltas): number {
  return (
    (d.deltaPitchSt >= 1.5 ? 0.35 : 0) +
    (d.deltaEnergyDb >= 3.5 ? 0.35 : 0) +
    (d.deltaSpeechRateRatio >= 1.16 ? 0.35 : 0)
  );
}

function classifyOpeningState(deltas: OpeningDeltas): {
  state: OpeningVocalState;
  confidence: number;
} {
  const fatigueScore = scoreFatigue(deltas);
  const strainScore = scoreStrain(deltas);
  const wiredScore = scoreWired(deltas);

  if (fatigueScore >= 0.6 && fatigueScore >= strainScore) {
    return { state: 'flat_or_fatigued', confidence: round3(Math.min(0.95, fatigueScore)) };
  }
  if (strainScore >= 0.6 && strainScore >= wiredScore) {
    return { state: 'strained_or_tense', confidence: round3(Math.min(0.95, strainScore)) };
  }
  if (wiredScore >= 0.65) {
    return { state: 'elevated_or_wired', confidence: round3(Math.min(0.95, wiredScore)) };
  }
  return { state: 'baseline_normal', confidence: 0.8 };
}

/**
 * Evaluate the first ~4 seconds of voiced call observations against the user's 30-day
 * numeric rolling vocal baseline (`VocalBaselineSnapshot`).
 */
export function evaluateOpeningVocalRead(
  observations: readonly VocalBiomarkerObservation[],
  baseline: VocalBaselineSnapshot | null | undefined
): OpeningVocalRead {
  const observedVoicedMs = observations.reduce((sum, o) => sum + Math.max(0, o.voicedMs), 0);
  if (
    !baseline ||
    baseline.sampleCount < MIN_BASELINE_SAMPLES ||
    observedVoicedMs < MIN_OPENING_VOICED_MS
  ) {
    return neutralRead(observedVoicedMs, baseline?.sampleCount ?? 0);
  }

  const deltas = computeOpeningDeltas(observations, baseline);
  const { state, confidence } = classifyOpeningState(deltas);
  const template = STATE_TEMPLATES[state];

  return {
    observedVoicedMs,
    baselineSamples: baseline.sampleCount,
    ...deltas,
    ...template,
    confidence,
  };
}

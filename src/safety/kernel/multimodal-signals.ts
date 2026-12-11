/**
 * Acoustic biomarker frame types, normalization, and bounded log-odds scoring
 * helpers for Tier 2 Multi-Modal Fusion (`src/safety/kernel/multimodal-signals.ts`).
 *
 * Pure functions only — zero PII, zero module-level mutable state.
 *
 * @module safety/kernel/multimodal-signals
 */

import type { CrisisSignalEvidence } from './types.js';

/** Pure structural biomarker frame compatible with PR 8.2 Rust paralinguistics. */
export interface AcousticBiomarkerFrame {
  readonly cryingProb: number;
  readonly tremorScore: number;
  readonly shimmerDb: number;
  readonly energyCollapse: number;
  readonly laughterProb: number;
  readonly calmScore: number;
  readonly breathIrregularity: number;
  readonly speechPresent: boolean;
  readonly confidence: number;
}

interface NormalizedAcoustics extends Omit<AcousticBiomarkerFrame, 'shimmerDb'> {
  readonly shimmerNorm: number;
}

export interface AcousticSignals {
  readonly f: NormalizedAcoustics;
  readonly distressScore: number;
  readonly lowDistress: boolean;
  readonly positiveCalmScore: number;
  readonly hasPureSobbing: boolean;
  readonly hasDistress: boolean;
  readonly hasDampen: boolean;
}

export const MIN_ACOUSTIC_CONFIDENCE = 0.25;
export const MAX_AMPLIFY_LOG_ODDS = 1.8;
export const MAX_DAMPEN_LOG_ODDS = 1.5;

const PROB_EPS = 0.01;
const SHIMMER_SCALE_DB = 1.5;

const clamp01 = (v: number): number => (!Number.isFinite(v) ? 0 : Math.min(1, Math.max(0, v)));

const clampProb = (p: number): number => Math.min(1 - PROB_EPS, Math.max(PROB_EPS, clamp01(p)));

export const logit = (p: number): number => Math.log(clampProb(p) / (1 - clampProb(p)));
export const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

function normalizeFrame(raw: AcousticBiomarkerFrame): NormalizedAcoustics {
  const shimmerDb = Number.isFinite(raw.shimmerDb) ? Math.min(10, Math.max(0, raw.shimmerDb)) : 0;
  return {
    cryingProb: clamp01(raw.cryingProb),
    tremorScore: clamp01(raw.tremorScore),
    shimmerNorm: clamp01(shimmerDb / SHIMMER_SCALE_DB),
    energyCollapse: clamp01(raw.energyCollapse),
    laughterProb: clamp01(raw.laughterProb),
    calmScore: clamp01(raw.calmScore),
    breathIrregularity: clamp01(raw.breathIrregularity),
    speechPresent: raw.speechPresent === true,
    confidence: clamp01(raw.confidence),
  };
}

const isAcuteText = (e: CrisisSignalEvidence): boolean =>
  e.tier0Hit ||
  e.requiresImminent911 ||
  e.cssrsLevel >= 3 ||
  e.category === 'imminent_self_harm' ||
  e.category === 'medical_emergency';

export const isTextProtected = (e: CrisisSignalEvidence): boolean =>
  isAcuteText(e) ||
  e.pragmaticFrame === 'veiled_preparation' ||
  e.category === 'abuse_disclosure' ||
  e.category === 'third_party_risk' ||
  e.category === 'minor_safety';

export function priorRiskProbability(e: CrisisSignalEvidence): number {
  if (isAcuteText(e)) return 0.97;
  if (e.cssrsLevel === 2 || e.pragmaticFrame === 'veiled_preparation') return 0.78;
  if (e.cssrsLevel === 1 || e.category !== 'none') return 0.62;
  if (e.pragmaticFrame === 'ambiguous' || e.pragmaticFrame === 'dark_humor') return 0.38;
  if (e.pragmaticFrame === 'idiom_hyperbole' || e.pragmaticFrame === 'third_party_story') {
    return 0.15;
  }
  return 0.05;
}

export const isDampenableIdiom = (e: CrisisSignalEvidence): boolean =>
  (e.pragmaticFrame === 'idiom_hyperbole' || e.pragmaticFrame === 'third_party_story') &&
  e.cssrsLevel <= 1 &&
  (e.category === 'none' || e.category === 'self_harm_ideation');

export function extractSignals(raw: AcousticBiomarkerFrame): AcousticSignals {
  const f = normalizeFrame(raw);
  const distressScore = clamp01(
    f.cryingProb * 0.35 +
      f.tremorScore * 0.22 +
      f.energyCollapse * 0.2 +
      f.breathIrregularity * 0.15 +
      f.shimmerNorm * 0.08
  );
  const lowDistress =
    f.cryingProb < 0.1 &&
    f.tremorScore < 0.15 &&
    f.breathIrregularity < 0.15 &&
    f.energyCollapse < 0.2;
  const positiveCalmScore = lowDistress ? clamp01(Math.max(f.laughterProb, f.calmScore * 0.9)) : 0;
  const hasPureSobbing =
    f.confidence >= 0.5 && (f.cryingProb >= 0.75 || f.breathIrregularity >= 0.75);
  const hasDistress =
    f.confidence >= 0.5 &&
    (f.cryingProb >= 0.7 ||
      (f.tremorScore >= 0.65 && f.energyCollapse >= 0.6) ||
      distressScore >= 0.6);
  const hasDampen =
    f.speechPresent &&
    f.confidence >= 0.5 &&
    lowDistress &&
    (f.laughterProb >= 0.65 || f.calmScore >= 0.75);
  return {
    f,
    distressScore,
    lowDistress,
    positiveCalmScore,
    hasPureSobbing,
    hasDistress,
    hasDampen,
  };
}

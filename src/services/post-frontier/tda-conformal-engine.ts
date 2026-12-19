/**
 * Post-Frontier P2 — Persistent Homology (H1 Life-Cycle Detector)
 * & Adaptive Conformal Inference (Gibbs & Candes ACI + Distribution-Free Shift Test)
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/post-frontier/tda-conformal-engine
 */

import { computeH1Pairs, findPeriodicStructure } from './tda-vr-homology.js';

export interface LifeTrajectoryPoint {
  readonly dayIndex: number;
  readonly energy: number;
  readonly stress: number;
  readonly sleepHours: number;
  readonly socialConnection: number;
  readonly workLoad: number;
}

interface PersistenceCycle {
  readonly birth: number;
  readonly death: number;
  readonly persistence: number;
  readonly estimatedSpanDays: number;
}

interface TdaLifeCycleResult {
  readonly pointCount: number;
  readonly cyclesDetected: number;
  readonly maxPersistence: number;
  readonly dominantPeriodDays: number | null;
  readonly topCycles: readonly PersistenceCycle[];
  readonly insight: string;
}

export interface ConformalIntervalInput {
  readonly pointForecast: number;
  readonly historicalResiduals: readonly number[];
  readonly targetAlpha?: number;
  readonly stepSizeGamma?: number;
  readonly windowSize?: number;
}

type CalibrationTier = 'tight_high_confidence' | 'moderate_calibrated' | 'wide_regime_shift';

interface ConformalIntervalResult {
  readonly lower: number;
  readonly upper: number;
  readonly halfWidth: number;
  readonly targetCoverage: number;
  readonly adaptedAlpha: number;
  readonly empiricalCoverage: number;
  readonly regimeShiftDetected: boolean;
  readonly calibrationTier: CalibrationTier;
  readonly voiceGuidance: string;
}

const MAX_TDA_POINTS = 36;
const NULL_PERMUTATIONS = 25;
const round4 = (v: number): number => Number(v.toFixed(4));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function standardize(points: readonly LifeTrajectoryPoint[]): number[][] {
  const raw = points.map((p) => [p.energy, p.stress, p.sleepHours, p.socialConnection, p.workLoad]);
  const n = raw.length;
  const means = [0, 0, 0, 0, 0];
  for (const r of raw) for (let d = 0; d < 5; d += 1) means[d] = (means[d] ?? 0) + (r[d] ?? 0) / n;
  const vars = [0, 0, 0, 0, 0];
  for (const r of raw) {
    for (let d = 0; d < 5; d += 1)
      vars[d] = (vars[d] ?? 0) + ((r[d] ?? 0) - (means[d] ?? 0)) ** 2 / n;
  }
  const scales = vars.map((v) => (Math.sqrt(v) > 1e-6 ? Math.sqrt(v) : 1));
  return raw.map((r) => r.map((v, d) => (v - (means[d] ?? 0)) / (scales[d] ?? 1)));
}

function buildTakensEmbedding(
  arr: ReadonlyArray<readonly number[]>,
  a: number,
  b: number,
  del: number
): number[][] {
  const out: number[][] = [];
  for (let t = 0; t + del < arr.length; t += 1) {
    out.push([arr[t]?.[a] ?? 0, arr[t + del]?.[a] ?? 0, arr[t]?.[b] ?? 0]);
  }
  return out;
}

/**
 * Exact Z2 H1 persistent homology over Takens time-delay embedding calibrated
 * against a 25-shuffle day-permutation null (p <= 0.04) with ACF period estimation.
 */
export function detectLifeCyclesTda(points: readonly LifeTrajectoryPoint[]): TdaLifeCycleResult {
  const slice = [...points].sort((a, b) => a.dayIndex - b.dayIndex).slice(-MAX_TDA_POINTS);
  const n = slice.length;
  if (n < 8) {
    return {
      pointCount: n,
      cyclesDetected: 0,
      maxPersistence: 0,
      dominantPeriodDays: null,
      topCycles: [],
      insight: 'Fewer than 8 trajectory observations; no topological cycle analysis available.',
    };
  }

  const z = standardize(slice);
  const { bestLag, acfScore, d1, d2 } = findPeriodicStructure(z);
  const delay = Math.max(1, Math.round(bestLag / 4));
  const obsPairs = computeH1Pairs(buildTakensEmbedding(z, d1, d2, delay));
  const obsMax = obsPairs[0]?.persistence ?? 0;

  let seed = (n * 2654435761) >>> 0;
  const nextRand = (): number => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let maxNullAcf = 0;
  const nullPersList: number[] = [];
  for (let b = 0; b < NULL_PERMUTATIONS; b += 1) {
    const shuf = [...z];
    for (let i = shuf.length - 1; i > 0; i -= 1) {
      const j = Math.floor(nextRand() * (i + 1));
      const tmp = shuf[i]!;
      shuf[i] = shuf[j]!;
      shuf[j] = tmp;
    }
    const ns = findPeriodicStructure(shuf);
    if (ns.acfScore > maxNullAcf) maxNullAcf = ns.acfScore;
    if (b < 10) {
      const np = computeH1Pairs(
        buildTakensEmbedding(shuf, ns.d1, ns.d2, Math.max(1, Math.round(ns.bestLag / 4)))
      );
      nullPersList.push(np[0]?.persistence ?? 0);
    }
  }
  nullPersList.sort((a, b) => a - b);
  const nullPersMed = nullPersList[Math.floor(nullPersList.length / 2)] ?? 0;

  const steps: number[] = [];
  for (let i = 1; i < n; i += 1) {
    steps.push(Math.max(1, (slice[i]?.dayIndex ?? i) - (slice[i - 1]?.dayIndex ?? i - 1)));
  }
  steps.sort((a, b) => a - b);
  const estPeriodDays = Math.max(
    2,
    Math.round(bestLag * (steps[Math.floor(steps.length / 2)] ?? 1))
  );

  const significant =
    acfScore > Math.max(0.75, maxNullAcf * 1.05) && obsMax > Math.max(0.35, nullPersMed * 1.15);
  const topCycles: PersistenceCycle[] = significant
    ? obsPairs
        .slice(0, 3)
        .filter((p) => p.persistence >= 0.35)
        .map((p) => ({
          birth: round4(p.birth),
          death: round4(p.death),
          persistence: round4(p.persistence),
          estimatedSpanDays: estPeriodDays,
        }))
    : [];

  return {
    pointCount: n,
    cyclesDetected: topCycles.length,
    maxPersistence: topCycles[0]?.persistence ?? 0,
    dominantPeriodDays: topCycles.length > 0 ? estPeriodDays : null,
    topCycles,
    insight:
      topCycles.length > 0
        ? `Detected ${topCycles.length} persistent H1 life cycle(s) (persistence ${topCycles[0]?.persistence}, period ~${estPeriodDays}d, p <= 0.04 vs day-shuffled null).`
        : 'Trajectory is consistent with an acyclic or noise null; no recurring H1 cycle detected.',
  };
}

function conformalQuantile(absResiduals: readonly number[], alpha: number): number {
  if (absResiduals.length === 0) return 0;
  const sorted = [...absResiduals].sort((a, b) => a - b);
  const idx = clamp(Math.ceil((1 - alpha) * (sorted.length + 1)) - 1, 0, sorted.length - 1);
  return sorted[idx] ?? sorted[sorted.length - 1] ?? 0;
}

/** Distribution-free one-sided Mann-Whitney U Z-score testing tail > baseline. */
function mannWhitneyTailZ(absRes: readonly number[]): number {
  const n = absRes.length;
  if (n < 12) return 0;
  const n2 = Math.min(20, Math.floor(n / 3));
  const n1 = n - n2;
  const combined = absRes.map((v, i) => ({ v, isTail: i >= n1 })).sort((a, b) => a.v - b.v);
  let r2 = 0;
  for (let i = 0; i < combined.length;) {
    let j = i;
    while (j < combined.length && combined[j]?.v === combined[i]?.v) j += 1;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k += 1) if (combined[k]?.isTail) r2 += avgRank;
    i = j;
  }
  const u2 = r2 - (n2 * (n2 + 1)) / 2;
  const meanU = (n1 * n2) / 2;
  const stdU = Math.sqrt((n1 * n2 * (n1 + n2 + 1)) / 12);
  return stdU > 1e-9 ? (u2 - meanU) / stdU : 0;
}

/** Distribution-free Adaptive Conformal Inference (ACI) with CUSUM + Mann-Whitney shift detection. */
export function calibrateConformalInterval(input: ConformalIntervalInput): ConformalIntervalResult {
  const targetAlpha = clamp(input.targetAlpha ?? 0.1, 0.02, 0.4);
  const gamma = clamp(input.stepSizeGamma ?? 0.05, 0.005, 0.25);
  const windowSize = clamp(Math.floor(input.windowSize ?? 24), 4, 200);
  const absRes = input.historicalResiduals.map((r) => Math.abs(r));

  let alphaT = targetAlpha;
  let evaluated = 0;
  let covered = 0;
  let cusum = 0;
  let maxCusum = 0;

  for (let t = 4; t < absRes.length; t += 1) {
    const qT = conformalQuantile(absRes.slice(Math.max(0, t - windowSize), t), alphaT);
    const err = (absRes[t] ?? 0) > qT ? 1 : 0;
    evaluated += 1;
    if (err === 0) covered += 1;
    cusum = Math.max(0, cusum + (err - targetAlpha - 0.15));
    if (cusum > maxCusum) maxCusum = cusum;
    alphaT = clamp(alphaT + gamma * (targetAlpha - err), 0.01, 0.5);
  }

  const halfWidth = round4(conformalQuantile(absRes.slice(-windowSize), alphaT));
  const empiricalCoverage = evaluated > 0 ? round4(covered / evaluated) : round4(1 - targetAlpha);
  const mwZ = mannWhitneyTailZ(absRes);
  const regimeShiftDetected = mwZ >= 2.48 || maxCusum >= 3.0;
  const calibrationTier: CalibrationTier = regimeShiftDetected
    ? 'wide_regime_shift'
    : halfWidth <= 0.35
      ? 'tight_high_confidence'
      : 'moderate_calibrated';

  const voiceGuidance =
    calibrationTier === 'wide_regime_shift'
      ? 'Recent forecast residuals shifted out-of-distribution; express calibrated uncertainty and ask before acting.'
      : calibrationTier === 'tight_high_confidence'
        ? 'Residuals are tightly calibrated; safe to speak concisely with grounded confidence.'
        : 'Forecast interval is steadily calibrated; offer gentle check-in framing.';

  return {
    lower: round4(input.pointForecast - halfWidth),
    upper: round4(input.pointForecast + halfWidth),
    halfWidth,
    targetCoverage: round4(1 - targetAlpha),
    adaptedAlpha: round4(alphaT),
    empiricalCoverage,
    regimeShiftDetected,
    calibrationTier,
    voiceGuidance,
  };
}

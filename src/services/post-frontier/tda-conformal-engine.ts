/**
 * Post-Frontier P2 — Persistent Homology (H1 Life-Cycle Detector)
 * & Adaptive Conformal Inference (Gibbs & Candes ACI)
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/post-frontier/tda-conformal-engine
 */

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
const PERSISTENCE_THRESHOLD = 0.25;

const round4 = (v: number): number => Number(v.toFixed(4));
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

function standardizePoints(points: readonly LifeTrajectoryPoint[]): number[][] {
  const raw = points.map((p) => [p.energy, p.stress, p.sleepHours, p.socialConnection, p.workLoad]);
  const n = raw.length;
  const means = [0, 0, 0, 0, 0];
  for (const row of raw) {
    for (let d = 0; d < 5; d += 1) means[d] = (means[d] ?? 0) + (row[d] ?? 0) / n;
  }
  const vars = [0, 0, 0, 0, 0];
  for (const row of raw) {
    for (let d = 0; d < 5; d += 1) {
      const diff = (row[d] ?? 0) - (means[d] ?? 0);
      vars[d] = (vars[d] ?? 0) + (diff * diff) / n;
    }
  }
  const scales = vars.map((v) => {
    const s = Math.sqrt(v);
    return s > 1e-6 ? s : 1;
  });
  return raw.map((row) => row.map((val, d) => (val - (means[d] ?? 0)) / (scales[d] ?? 1)));
}

function euclidean(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

/** Symmetric difference of two descending-sorted integer arrays (Z2 column addition). */
function xorDescending(a: readonly number[], b: readonly number[]): number[] {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ai = a[i] ?? -1;
    const bj = b[j] ?? -1;
    if (ai === bj) {
      i += 1;
      j += 1;
    } else if (ai > bj) {
      out.push(ai);
      i += 1;
    } else {
      out.push(bj);
      j += 1;
    }
  }
  while (i < a.length) out.push(a[i++] ?? -1);
  while (j < b.length) out.push(b[j++] ?? -1);
  return out;
}

/**
 * Exact Z2 H1 persistent homology over the Vietoris-Rips 2-skeleton of a
 * standardized longitudinal life-state trajectory.
 */
export function detectLifeCyclesTda(points: readonly LifeTrajectoryPoint[]): TdaLifeCycleResult {
  const slice = points.slice(-MAX_TDA_POINTS);
  const n = slice.length;
  if (n < 4) {
    return {
      pointCount: n,
      cyclesDetected: 0,
      maxPersistence: 0,
      dominantPeriodDays: null,
      topCycles: [],
      insight: 'Fewer than 4 trajectory observations; no topological cycle analysis available.',
    };
  }

  const coords = standardizePoints(slice);
  const dist: number[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
  const edges: Array<{ u: number; v: number; d: number }> = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const d = euclidean(coords[i] ?? [], coords[j] ?? []);
      const ri = dist[i];
      const rj = dist[j];
      if (ri) ri[j] = d;
      if (rj) rj[i] = d;
      edges.push({ u: i, v: j, d });
    }
  }
  edges.sort((a, b) => a.d - b.d || a.u - b.u || a.v - b.v);

  const edgeIndex = new Map<number, number>();
  edges.forEach((e, idx) => edgeIndex.set(e.u * n + e.v, idx));

  const triangles: Array<{ e0: number; e1: number; e2: number; d: number }> = [];
  for (let i = 0; i < n; i += 1) {
    const ri = dist[i] ?? [];
    for (let j = i + 1; j < n; j += 1) {
      const rj = dist[j] ?? [];
      const eij = edgeIndex.get(i * n + j);
      if (eij === undefined) continue;
      for (let k = j + 1; k < n; k += 1) {
        const eik = edgeIndex.get(i * n + k);
        const ejk = edgeIndex.get(j * n + k);
        if (eik === undefined || ejk === undefined) continue;
        triangles.push({
          e0: eij,
          e1: eik,
          e2: ejk,
          d: Math.max(ri[j] ?? 0, ri[k] ?? 0, rj[k] ?? 0),
        });
      }
    }
  }
  triangles.sort((a, b) => a.d - b.d || a.e2 - b.e2);

  const pivotToCol = new Map<number, number[]>();
  const cycles: PersistenceCycle[] = [];
  for (const tri of triangles) {
    let col = [tri.e0, tri.e1, tri.e2].sort((a, b) => b - a);
    while (col.length > 0 && col[0] !== undefined && pivotToCol.has(col[0])) {
      col = xorDescending(col, pivotToCol.get(col[0]) ?? []);
    }
    const low = col[0];
    if (low === undefined) continue;
    pivotToCol.set(low, col);
    const birthEdge = edges[low];
    if (!birthEdge) continue;
    const persistence = tri.d - birthEdge.d;
    if (persistence < PERSISTENCE_THRESHOLD) continue;
    let minDay = Infinity;
    let maxDay = -Infinity;
    for (const eIdx of col) {
      const ed = edges[eIdx];
      if (!ed) continue;
      minDay = Math.min(minDay, slice[ed.u]?.dayIndex ?? 0, slice[ed.v]?.dayIndex ?? 0);
      maxDay = Math.max(maxDay, slice[ed.u]?.dayIndex ?? 0, slice[ed.v]?.dayIndex ?? 0);
    }
    cycles.push({
      birth: round4(birthEdge.d),
      death: round4(tri.d),
      persistence: round4(persistence),
      estimatedSpanDays: Number.isFinite(minDay) ? Math.max(1, Math.round(maxDay - minDay)) : 1,
    });
  }

  cycles.sort((a, b) => b.persistence - a.persistence);
  const topCycles = cycles.slice(0, 3);
  const maxPersistence = topCycles[0]?.persistence ?? 0;
  const dominantPeriodDays = topCycles[0]?.estimatedSpanDays ?? null;
  const insight =
    topCycles.length > 0
      ? `Detected ${topCycles.length} persistent H1 life cycle(s) (max persistence ${maxPersistence}, span ~${dominantPeriodDays}d); inspect recurring energy/stress rebound loop.`
      : 'Trajectory is topologically acyclic at current resolution; no recurring H1 burnout loop detected.';

  return {
    pointCount: n,
    cyclesDetected: topCycles.length,
    maxPersistence,
    dominantPeriodDays,
    topCycles,
    insight,
  };
}

function conformalQuantile(absResiduals: readonly number[], alpha: number): number {
  if (absResiduals.length === 0) return 0;
  const sorted = [...absResiduals].sort((a, b) => a - b);
  const n = sorted.length;
  const idx = clamp(Math.ceil((1 - alpha) * (n + 1)) - 1, 0, n - 1);
  return sorted[idx] ?? sorted[n - 1] ?? 0;
}

/**
 * Distribution-free Adaptive Conformal Inference (ACI) prediction interval
 * with online miscoverage feedback: alpha_{t+1} = alpha_t + gamma * (alpha_target - err_t).
 */
export function calibrateConformalInterval(input: ConformalIntervalInput): ConformalIntervalResult {
  const targetAlpha = clamp(input.targetAlpha ?? 0.1, 0.02, 0.4);
  const gamma = clamp(input.stepSizeGamma ?? 0.05, 0.005, 0.25);
  const windowSize = clamp(Math.floor(input.windowSize ?? 24), 4, 200);
  const absRes = input.historicalResiduals.map((r) => Math.abs(r));

  let alphaT = targetAlpha;
  let evaluated = 0;
  let covered = 0;
  const recentErrors: number[] = [];

  for (let t = 4; t < absRes.length; t += 1) {
    const qT = conformalQuantile(absRes.slice(Math.max(0, t - windowSize), t), alphaT);
    const err = (absRes[t] ?? 0) > qT ? 1 : 0;
    evaluated += 1;
    if (err === 0) covered += 1;
    recentErrors.push(err);
    alphaT = clamp(alphaT + gamma * (targetAlpha - err), 0.01, 0.5);
  }

  const halfWidth = round4(conformalQuantile(absRes.slice(-windowSize), alphaT));
  const empiricalCoverage = evaluated > 0 ? round4(covered / evaluated) : round4(1 - targetAlpha);
  const recentWindow = recentErrors.slice(-Math.min(6, recentErrors.length));
  const recentErrRate =
    recentWindow.length > 0 ? recentWindow.reduce((a, b) => a + b, 0) / recentWindow.length : 0;
  const regimeShiftDetected = alphaT < targetAlpha * 0.7 || recentErrRate > targetAlpha + 0.2;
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

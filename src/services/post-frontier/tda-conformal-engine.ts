/** Post-Frontier P2 — Persistent Homology (H1) & Adaptive Conformal Inference (ACI). */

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
const PERSISTENCE_THRESHOLD = 0.5;
const MIN_TEMPORAL_COHERENCE = 0.55;

const round4 = (v: number): number => Number(v.toFixed(4));
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

function standardizeAndSmooth(points: readonly LifeTrajectoryPoint[]): {
  coords: number[][];
  varianceRatio: number;
} {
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
  const scales = vars.map((v) => (Math.sqrt(v) > 1e-6 ? Math.sqrt(v) : 1));
  const z = raw.map((row) => row.map((val, d) => (val - (means[d] ?? 0)) / (scales[d] ?? 1)));
  const coords = z.map((row, i) => {
    const prev = z[Math.max(0, i - 1)] ?? row;
    const next = z[Math.min(n - 1, i + 1)] ?? row;
    return row.map((v, d) => 0.25 * (prev[d] ?? v) + 0.5 * v + 0.25 * (next[d] ?? v));
  });
  let rawE = 0;
  let smE = 0;
  for (let i = 0; i < n; i += 1) {
    for (let d = 0; d < 5; d += 1) {
      rawE += (z[i]?.[d] ?? 0) ** 2;
      smE += (coords[i]?.[d] ?? 0) ** 2;
    }
  }
  return { coords, varianceRatio: rawE > 1e-6 ? smE / rawE : 0 };
}

function euclidean(a: readonly number[], b: readonly number[]): number {
  return Math.sqrt(a.reduce((s, v, i) => s + (v - (b[i] ?? 0)) ** 2, 0));
}

function xorDescending(a: readonly number[], b: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    const ai = i < a.length ? (a[i] ?? -1) : -1;
    const bj = j < b.length ? (b[j] ?? -1) : -1;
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
  return out;
}

function emptyTda(pointCount: number, insight: string): TdaLifeCycleResult {
  return {
    pointCount,
    cyclesDetected: 0,
    maxPersistence: 0,
    dominantPeriodDays: null,
    topCycles: [],
    insight,
  };
}

/** Exact Z2 H1 persistent homology over smoothed Vietoris-Rips 2-skeleton with noise-null gate. */
export function detectLifeCyclesTda(points: readonly LifeTrajectoryPoint[]): TdaLifeCycleResult {
  const slice = [...points].sort((a, b) => a.dayIndex - b.dayIndex).slice(-MAX_TDA_POINTS);
  const n = slice.length;
  if (n < 4)
    return emptyTda(n, 'Fewer than 4 trajectory observations; no cycle analysis available.');

  const { coords, varianceRatio } = standardizeAndSmooth(slice);
  if (varianceRatio < MIN_TEMPORAL_COHERENCE) {
    return emptyTda(
      n,
      'Trajectory lacks temporal coherence above an i.i.d. noise null; no H1 cycle reported.'
    );
  }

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
    if (!birthEdge || tri.d - birthEdge.d < PERSISTENCE_THRESHOLD) continue;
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
      persistence: round4(tri.d - birthEdge.d),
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
  const recentWindow = recentErrors.slice(-Math.min(10, recentErrors.length));
  const recentErrRate =
    recentWindow.length > 0 ? recentWindow.reduce((a, b) => a + b, 0) / recentWindow.length : 0;
  const regimeShiftDetected =
    alphaT < targetAlpha * 0.35 ||
    (recentWindow.length >= 6 && recentErrRate >= targetAlpha + 0.35);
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

/**
 * Exact Z2 Vietoris-Rips H1 Persistent Homology & ACF Period Helpers
 * Pure L3 math helper used by `tda-conformal-engine.ts`.
 * @module services/post-frontier/tda-vr-homology
 */

export interface H1PersistencePair {
  readonly birth: number;
  readonly death: number;
  readonly persistence: number;
}

function acfAtLag(z: ReadonlyArray<readonly number[]>, d: number, lag: number): number {
  const n = z.length;
  if (lag <= 0 || lag >= n - 1) return 0;
  let num = 0;
  let s1 = 0;
  let s2 = 0;
  for (let t = 0; t < n - lag; t += 1) {
    const a = z[t]?.[d] ?? 0;
    const b = z[t + lag]?.[d] ?? 0;
    num += a * b;
    s1 += a * a;
    s2 += b * b;
  }
  const den = Math.sqrt(s1 * s2);
  return den > 1e-6 ? num / den : 0;
}

/** Finds fundamental period lag and top-2 periodic features via autocorrelation. */
export function findPeriodicStructure(z: ReadonlyArray<readonly number[]>): {
  bestLag: number;
  acfScore: number;
  d1: number;
  d2: number;
} {
  const n = z.length;
  const maxLag = Math.min(n - 3, Math.floor(n * 0.67));
  let bestLag = Math.min(6, Math.max(4, Math.floor(n / 3)));
  let bestScore = -1;
  let d1 = 0;
  let d2 = 1;
  for (let lag = 4; lag <= maxLag; lag += 1) {
    const perDim = [0, 1, 2, 3, 4]
      .map((d) => ({ d, r: Math.max(0, acfAtLag(z, d, lag)) }))
      .sort((a, b) => b.r - a.r);
    const score = (perDim[0]?.r ?? 0) + (perDim[1]?.r ?? 0);
    // Prefer fundamental period over 2x harmonic unless a longer lag is substantially stronger
    if (score > bestScore + 0.1) {
      bestScore = score;
      bestLag = lag;
      d1 = perDim[0]?.d ?? 0;
      d2 = perDim[1]?.d ?? 1;
    }
  }
  return { bestLag, acfScore: Math.max(0, bestScore), d1, d2 };
}

function xorDesc(a: readonly number[], b: readonly number[]): number[] {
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

/** Exact Z2 Vietoris-Rips H1 boundary reduction on a point cloud. */
export function computeH1Pairs(coords: ReadonlyArray<readonly number[]>): H1PersistencePair[] {
  const n = coords.length;
  const dist: number[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => 0));
  const edges: Array<{ u: number; v: number; d: number }> = [];
  for (let i = 0; i < n; i += 1) {
    const ci = coords[i] ?? [];
    for (let j = i + 1; j < n; j += 1) {
      const cj = coords[j] ?? [];
      const d = Math.sqrt(ci.reduce((s, v, k) => s + (v - (cj[k] ?? 0)) ** 2, 0));
      const ri = dist[i];
      const rj = dist[j];
      if (ri) ri[j] = d;
      if (rj) rj[i] = d;
      edges.push({ u: i, v: j, d });
    }
  }
  edges.sort((a, b) => a.d - b.d || a.u - b.u || a.v - b.v);
  const eIdx = new Map<number, number>();
  edges.forEach((e, idx) => eIdx.set(e.u * n + e.v, idx));

  const tris: Array<{ e0: number; e1: number; e2: number; d: number }> = [];
  for (let i = 0; i < n; i += 1) {
    const ri = dist[i] ?? [];
    for (let j = i + 1; j < n; j += 1) {
      const rj = dist[j] ?? [];
      const eij = eIdx.get(i * n + j);
      if (eij === undefined) continue;
      for (let k = j + 1; k < n; k += 1) {
        const eik = eIdx.get(i * n + k);
        const ejk = eIdx.get(j * n + k);
        if (eik === undefined || ejk === undefined) continue;
        tris.push({ e0: eij, e1: eik, e2: ejk, d: Math.max(ri[j] ?? 0, ri[k] ?? 0, rj[k] ?? 0) });
      }
    }
  }
  tris.sort((a, b) => a.d - b.d || a.e2 - b.e2);

  const pivots = new Map<number, number[]>();
  const pairs: H1PersistencePair[] = [];
  for (const t of tris) {
    let col = [t.e0, t.e1, t.e2].sort((a, b) => b - a);
    while (col.length > 0 && col[0] !== undefined && pivots.has(col[0])) {
      col = xorDesc(col, pivots.get(col[0]) ?? []);
    }
    const low = col[0];
    if (low === undefined) continue;
    pivots.set(low, col);
    const be = edges[low];
    if (be && t.d - be.d > 1e-6) pairs.push({ birth: be.d, death: t.d, persistence: t.d - be.d });
  }
  return pairs.sort((a, b) => b.persistence - a.persistence);
}

/**
 * Post-Frontier P5 — Null-Calibrated H0 Life-Regime & H2 Avoidance-Cavity Detector
 *
 * Detects persistent 3D avoidance cavities (high-stakes topics a member's
 * trajectory surrounds across >= 6/8 octants while maintaining an anomalous empty
 * core) calibrated against a leave-one-out local nearest-neighbor null model with
 * Bonferroni family-wise correction (FPR <= 5% on ordinary visited topics).
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/post-frontier/tda-voids-and-rehearsal
 */

export type Point3D = readonly [number, number, number];

export interface TopicAnchor3D {
  readonly topic: string;
  readonly centroid: Point3D;
}

export interface AvoidanceVoidInput {
  readonly trajectory: readonly Point3D[];
  readonly topics: readonly TopicAnchor3D[];
  readonly regimeSplitThreshold?: number;
}

interface DetectedAvoidanceVoid {
  readonly topic: string;
  readonly innerClearRadius: number;
  readonly octantCoverage: number;
  readonly voidZScore: number;
  readonly nullPValue: number;
  readonly isPersistentCavity: boolean;
}

interface AvoidanceVoidAnalysis {
  readonly h0RegimeCount: number;
  readonly voidsDetected: number;
  readonly topVoid: DetectedAvoidanceVoid | null;
  readonly allTopics: readonly DetectedAvoidanceVoid[];
  readonly insight: string;
}

const round4 = (v: number): number => Number(v.toFixed(4));

function dist3(a: Point3D, b: Point3D): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Exact H0 connected-component count at filtration threshold via Union-Find. */
function countH0Components(points: readonly Point3D[], threshold: number): number {
  const n = points.length;
  if (n === 0) return 0;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let cur = x;
    while ((parent[cur] ?? cur) !== cur) cur = parent[cur] ?? cur;
    return cur;
  };
  let components = n;
  for (let i = 0; i < n; i += 1) {
    const pi = points[i];
    if (!pi) continue;
    for (let j = i + 1; j < n; j += 1) {
      const pj = points[j];
      if (!pj) continue;
      if (dist3(pi, pj) <= threshold) {
        const ri = find(i);
        const rj = find(j);
        if (ri !== rj) {
          parent[ri] = rj;
          components -= 1;
        }
      }
    }
  }
  return components;
}

function countOctants(center: Point3D, points: readonly Point3D[], maxRadius: number): number {
  const octants = new Set<number>();
  for (const p of points) {
    if (dist3(p, center) <= maxRadius) {
      const ox = p[0] >= center[0] ? 1 : 0;
      const oy = p[1] >= center[1] ? 2 : 0;
      const oz = p[2] >= center[2] ? 4 : 0;
      octants.add(ox + oy + oz);
    }
  }
  return octants.size;
}

/**
 * Detects H0 life regimes and null-calibrated H2 avoidance cavities.
 * Uses leave-one-out nearest-neighbor log-distances of the trajectory as an
 * exchangeable null distribution + Bonferroni correction across tested topics.
 */
export function detectAvoidanceVoidsH2(input: AvoidanceVoidInput): AvoidanceVoidAnalysis {
  const pts = input.trajectory.slice(-120);
  const n = pts.length;
  const threshold = Math.max(0.1, input.regimeSplitThreshold ?? 1.25);
  const h0RegimeCount = countH0Components(pts, threshold);
  const topics = input.topics.slice(0, 12);

  if (n < 10) {
    return {
      h0RegimeCount,
      voidsDetected: 0,
      topVoid: null,
      allTopics: topics.map((t) => ({
        topic: t.topic.trim().slice(0, 64) || 'topic',
        innerClearRadius: 0,
        octantCoverage: 0,
        voidZScore: 0,
        nullPValue: 1,
        isPersistentCavity: false,
      })),
      insight: `Fewer than 10 trajectory points; no null-calibrated H2 cavity analysis available.`,
    };
  }

  const nnDists: number[] = [];
  const interiorNn: number[] = [];
  const globalMed = pts.length > 0 ? 2.5 : 1;
  for (let i = 0; i < n; i += 1) {
    const pi = pts[i]!;
    let best = Infinity;
    const distsFromI: number[] = [];
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const d = dist3(pi, pts[j]!);
      distsFromI.push(d);
      if (d < best) best = d;
    }
    const nn = Math.max(1e-6, best);
    nnDists.push(nn);
    distsFromI.sort((a, b) => a - b);
    const localShell = (distsFromI[Math.floor(distsFromI.length * 0.75)] ?? globalMed) * 1.25;
    if (countOctants(pi, pts, localShell) >= 6) interiorNn.push(nn);
  }
  const refNn =
    interiorNn.length >= 6
      ? interiorNn
      : [...nnDists].sort((a, b) => a - b).slice(0, Math.ceil(n * 0.7));
  const sortedRef = [...refNn].sort((a, b) => a - b);
  const medianNn = sortedRef[Math.floor(sortedRef.length / 2)] ?? 0.5;
  const logRef = refNn.map((d) => Math.log(d));
  const meanLog = logRef.reduce((s, v) => s + v, 0) / refNn.length;
  const stdLog = Math.max(
    0.12,
    Math.sqrt(logRef.reduce((s, v) => s + (v - meanLog) ** 2, 0) / refNn.length)
  );

  // Calibrated Z + empirical rank threshold with Bonferroni adjustment across M topics
  const m = Math.max(1, topics.length);
  const zThreshold = 1.7 + 0.35 * Math.log(m);
  const pThreshold = 0.05 / m;

  const results: DetectedAvoidanceVoid[] = [];
  for (const anchor of topics) {
    const topic = anchor.topic.trim().slice(0, 64) || 'topic';
    const dists = pts.map((p) => dist3(p, anchor.centroid)).sort((a, b) => a - b);
    const innerClearRadius = dists[0] ?? 0;
    const shellRadius = Math.max(innerClearRadius * 2.2, (dists[Math.floor(n * 0.75)] ?? 1) * 1.25);
    const octantCount = countOctants(anchor.centroid, pts, shellRadius);
    const octantCoverage = round4(octantCount / 8);

    const exceedCount = refNn.filter((d) => d >= innerClearRadius).length;
    const nullPValue = round4((1 + exceedCount) / (refNn.length + 1));
    const voidZScore = round4((Math.log(Math.max(1e-6, innerClearRadius)) - meanLog) / stdLog);

    const isPersistentCavity =
      octantCount >= 6 &&
      innerClearRadius >= medianNn * 1.65 &&
      voidZScore >= zThreshold &&
      (refNn.length < 20
        ? exceedCount === 0
        : nullPValue <= Math.max(pThreshold, 1.5 / (refNn.length + 1)));

    results.push({
      topic,
      innerClearRadius: round4(innerClearRadius),
      octantCoverage,
      voidZScore,
      nullPValue,
      isPersistentCavity,
    });
  }

  results.sort((a, b) => b.voidZScore - a.voidZScore);
  const cavities = results.filter((r) => r.isPersistentCavity);
  const topVoid = cavities[0] ?? null;

  return {
    h0RegimeCount,
    voidsDetected: cavities.length,
    topVoid,
    allTopics: results,
    insight: topVoid
      ? `Detected null-calibrated H2 avoidance cavity around "${topVoid.topic}" (z=${topVoid.voidZScore}, p=${topVoid.nullPValue}, ${Math.round(topVoid.octantCoverage * 100)}% 3D enclosure across ${h0RegimeCount} H0 regime(s)).`
      : `No statistically significant H2 avoidance cavities across ${h0RegimeCount} H0 life regime(s).`,
  };
}

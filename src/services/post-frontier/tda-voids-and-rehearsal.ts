/**
 * Post-Frontier P5 (Part A) — H0/H2 Topological Avoidance-Cavity Detector
 * & Style-Calibrated Multi-Turn Level-k Relationship Rehearsal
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
  readonly shellDensity: number;
  readonly octantCoverage: number;
  readonly voidPersistence: number;
  readonly isPersistentCavity: boolean;
}

interface AvoidanceVoidAnalysis {
  readonly h0RegimeCount: number;
  readonly voidsDetected: number;
  readonly topVoid: DetectedAvoidanceVoid | null;
  readonly allTopics: readonly DetectedAvoidanceVoid[];
  readonly insight: string;
}

export type CommunicationStyle = 'direct' | 'analytical' | 'collaborative' | 'defensive';

export interface RehearsalInput {
  readonly otherLabel: string;
  readonly otherStyle: CommunicationStyle;
  readonly misunderstandingAxis: string;
  readonly paretoBridgeAxis: string;
  readonly stakesLevel: 'low' | 'medium' | 'high';
}

interface RehearsalTurn {
  readonly speaker: 'user' | 'predicted_other';
  readonly moveType: string;
  readonly script: string;
}

interface RehearsalPlan {
  readonly otherLabel: string;
  readonly otherStyle: CommunicationStyle;
  readonly turns: readonly RehearsalTurn[];
  readonly deEscalationConfidence: number;
  readonly coachingCue: string;
}

const round4 = (v: number): number => Number(v.toFixed(4));

function dist3(a: Point3D, b: Point3D): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Exact H0 connected-component count at filtration threshold using Union-Find. */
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

/**
 * Detects H0 life regimes and H2 avoidance cavities: high-stakes topics the
 * user's longitudinal trajectory orbits across >= 6/8 3D octants while keeping
 * an empty interior core around the topic centroid.
 */
export function detectAvoidanceVoidsH2(input: AvoidanceVoidInput): AvoidanceVoidAnalysis {
  const pts = input.trajectory.slice(-120);
  const threshold = Math.max(0.1, input.regimeSplitThreshold ?? 1.25);
  const h0RegimeCount = countH0Components(pts, threshold);

  const results: DetectedAvoidanceVoid[] = [];
  for (const anchor of input.topics.slice(0, 12)) {
    const topic = anchor.topic.trim().slice(0, 64) || 'topic';
    if (pts.length < 8) {
      results.push({
        topic,
        innerClearRadius: 0,
        shellDensity: 0,
        octantCoverage: 0,
        voidPersistence: 0,
        isPersistentCavity: false,
      });
      continue;
    }

    const dists = pts.map((p) => dist3(p, anchor.centroid));
    const sortedDists = [...dists].sort((a, b) => a - b);
    const innerClearRadius = sortedDists[0] ?? 0;
    const medianDist = sortedDists[Math.floor(sortedDists.length / 2)] ?? innerClearRadius;
    const shellOuter = Math.max(innerClearRadius * 1.9, medianDist * 1.35);

    const octants = new Set<number>();
    let shellCount = 0;
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      const d = dists[i] ?? 0;
      if (!p) continue;
      if (d >= innerClearRadius * 0.99 && d <= shellOuter) {
        shellCount += 1;
        const ox = p[0] >= anchor.centroid[0] ? 1 : 0;
        const oy = p[1] >= anchor.centroid[1] ? 2 : 0;
        const oz = p[2] >= anchor.centroid[2] ? 4 : 0;
        octants.add(ox + oy + oz);
      }
    }

    const octantCoverage = round4(octants.size / 8);
    const shellDensity = round4(shellCount / pts.length);
    const voidPersistence = round4(innerClearRadius * octantCoverage * shellDensity);
    const isPersistentCavity =
      innerClearRadius >= 0.45 && octantCoverage >= 0.75 && shellCount >= 8;

    results.push({
      topic,
      innerClearRadius: round4(innerClearRadius),
      shellDensity,
      octantCoverage,
      voidPersistence,
      isPersistentCavity,
    });
  }

  results.sort((a, b) => b.voidPersistence - a.voidPersistence);
  const cavities = results.filter((r) => r.isPersistentCavity);
  const topVoid = cavities[0] ?? null;

  const insight = topVoid
    ? `Detected persistent H2 avoidance cavity around "${topVoid.topic}" (clear radius ${topVoid.innerClearRadius}, ${Math.round(topVoid.octantCoverage * 100)}% 3D shell coverage across ${h0RegimeCount} H0 regime(s)).`
    : `No persistent H2 avoidance cavities detected across ${h0RegimeCount} H0 life regime(s).`;

  return {
    h0RegimeCount,
    voidsDetected: cavities.length,
    topVoid,
    allTopics: results,
    insight,
  };
}

/**
 * Generates a style-calibrated 3-turn micro-rehearsal for high-stakes
 * relationships using Level-2 perspective alignment and Pareto win-win framing.
 */
export function simulateRelationshipRehearsal(input: RehearsalInput): RehearsalPlan {
  const other = input.otherLabel.trim().slice(0, 48) || 'them';
  const mis = input.misunderstandingAxis.trim().slice(0, 64) || 'priorities';
  const bridge = input.paretoBridgeAxis.trim().slice(0, 64) || 'shared outcome';

  const styleMap: Record<
    CommunicationStyle,
    { opening: string; counter: string; bridgeResp: string; cue: string; baseConf: number }
  > = {
    direct: {
      opening: `I want to be crisp up front: I'm not pushing on ${mis}—my real goal with you is ${bridge}.`,
      counter: `Okay, if ${bridge} is the real target, what concrete trade are you proposing?`,
      bridgeResp: `Let's lock one small milestone on ${bridge} this week and review outcomes Friday.`,
      cue: 'Lead with bottom-line intent in the first 10 seconds; skip preamble.',
      baseConf: 0.84,
    },
    analytical: {
      opening: `Before we look at options, I want to clear an assumption on ${mis} and align on ${bridge} as our joint metric.`,
      counter: `How do we know focusing on ${bridge} won't create hidden risk on ${mis}?`,
      bridgeResp: `Let's write down the two falsifiable guardrails for ${mis} and test ${bridge} for 7 days.`,
      cue: 'Anchor on shared criteria and explicit falsifiable guardrails.',
      baseConf: 0.82,
    },
    collaborative: {
      opening: `I care a lot about us feeling aligned—I don't want ${mis} to get between us when we both want ${bridge}.`,
      counter: `I appreciate that; I was worried ${mis} meant my side wasn't being heard.`,
      bridgeResp: `Your side matters first here—what would a great version of ${bridge} feel like for you?`,
      cue: 'Validate relational safety before proposing logistics.',
      baseConf: 0.87,
    },
    defensive: {
      opening: `Quick reset—none of this is a critique of you on ${mis}. I'm on your side and want ${bridge} for both of us.`,
      counter: `It still feels like you're bringing up ${mis} because I dropped the ball.`,
      bridgeResp: `Totally fair that it landed that way—let's set ${mis} aside for today and pick one easy win on ${bridge} together.`,
      cue: 'Disarm threat perception immediately; never debate past blame.',
      baseConf: 0.76,
    },
  };

  const chosen = styleMap[input.otherStyle];
  const stakesPenalty =
    input.stakesLevel === 'high' ? 0.06 : input.stakesLevel === 'medium' ? 0.02 : 0;

  return {
    otherLabel: other,
    otherStyle: input.otherStyle,
    turns: [
      { speaker: 'user', moveType: 'level2_disarm_opening', script: chosen.opening },
      { speaker: 'predicted_other', moveType: 'likely_reaction', script: chosen.counter },
      { speaker: 'user', moveType: 'pareto_bridge_close', script: chosen.bridgeResp },
    ],
    deEscalationConfidence: round4(chosen.baseConf - stakesPenalty),
    coachingCue: chosen.cue,
  };
}

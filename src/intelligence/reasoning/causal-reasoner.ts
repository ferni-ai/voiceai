/**
 * Personal Causal Graph & 3-Hop REMI-Style Counterfactual Reasoner (PR 5.2).
 *
 * Operates purely over `OntologyEdge` (`causal` / `temporal` views) and
 * `OntologyHyperedge` records with:
 * - Strict exclusion of forgotten, retracted, superseded, and invalidated edges
 * - Bounded 3-hop cycle-safe traversal (`seen` set per path, zero recursion/overflow)
 * - Counterfactual intervention simulation with confidence decay & lag window
 * - Strict `ONTOLOGY_CAUSAL_BDI` flag gate (zero work when off) & zero-PII logging
 *
 * @module intelligence/reasoning/causal-reasoner
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  extractCausalLinks,
  isActiveCausalEdge,
  isActiveCausalHyperedge,
  type CausalDirection,
  type CausalPath,
  type CausalPathStep,
  type CausalTraversalInput,
  type CausalTraversalResult,
  type CounterfactualEffect,
  type CounterfactualSimulationInput,
  type CounterfactualSimulationResult,
  type InternalCausalLink,
  type ModifiableLever,
} from './causal-graph-links.js';
import { causalBdiEnabled, clamp01, clampUnit, round4 } from './types.js';

export {
  isActiveCausalEdge,
  isActiveCausalHyperedge,
  type CausalDirection,
  type CausalPath,
  type CausalPathStep,
  type CausalTraversalInput,
  type CausalTraversalResult,
  type CounterfactualEffect,
  type CounterfactualSimulationInput,
  type CounterfactualSimulationResult,
  type ModifiableLever,
};

const log = createLogger({ module: 'reasoning-causal' });

export const MAX_CAUSAL_HOPS = 3;
export const HOP_CONFIDENCE_DECAY = 0.82;
export const MAX_TRAVERSAL_PATHS = 64;

interface WalkFrame {
  readonly nodeId: string;
  readonly seen: ReadonlySet<string>;
  readonly steps: readonly CausalPathStep[];
  readonly polarity: 1 | -1;
  readonly confidence: number;
  readonly lagDays: number;
}

function walkDirection(
  startId: string,
  direction: 'downstream' | 'upstream',
  links: readonly InternalCausalLink[],
  hopLimit: number,
  minConfidence: number
): CausalPath[] {
  const adjacency = new Map<string, InternalCausalLink[]>();
  for (const link of links) {
    const key = direction === 'downstream' ? link.fromId : link.toId;
    const list = adjacency.get(key) ?? [];
    list.push(link);
    adjacency.set(key, list);
  }

  const queue: WalkFrame[] = [
    {
      nodeId: startId,
      seen: new Set([startId]),
      steps: [],
      polarity: 1,
      confidence: 1,
      lagDays: 0,
    },
  ];
  const paths: CausalPath[] = [];

  for (let head = 0; head < queue.length && paths.length < MAX_TRAVERSAL_PATHS; head++) {
    const frame = queue[head]!;
    if (frame.steps.length >= hopLimit) continue;
    for (const link of adjacency.get(frame.nodeId) ?? []) {
      const nextId = direction === 'downstream' ? link.toId : link.fromId;
      if (frame.seen.has(nextId)) continue;
      const stepConfidence =
        frame.confidence * HOP_CONFIDENCE_DECAY * link.strength * link.beliefFactor;
      if (stepConfidence < minConfidence) continue;

      const nextPolarity: 1 | -1 = (frame.polarity * link.polarity) as 1 | -1;
      const nextLag = round4(frame.lagDays + link.lagDays);
      const nextSteps: CausalPathStep[] = [
        ...frame.steps,
        {
          fromEntityId: frame.nodeId,
          toEntityId: nextId,
          edgeId: link.edgeId,
          hyperedgeId: link.hyperedgeId,
          predicate: link.predicate,
          polarity: link.polarity,
          strength: link.strength,
          lagDays: link.lagDays,
          modifiableByCaller: link.modifiableByCaller,
          supportingClaimIds: link.claimIds,
        },
      ];
      paths.push({
        sourceEntityId: startId,
        targetEntityId: nextId,
        direction,
        hops: nextSteps.length,
        netPolarity: nextPolarity,
        confidence: round4(stepConfidence),
        totalLagDays: nextLag,
        steps: nextSteps,
      });
      if (paths.length >= MAX_TRAVERSAL_PATHS) break;
      if (nextSteps.length < hopLimit) {
        const nextSeen = new Set(frame.seen);
        nextSeen.add(nextId);
        queue.push({
          nodeId: nextId,
          seen: nextSeen,
          steps: nextSteps,
          polarity: nextPolarity,
          confidence: stepConfidence,
          lagDays: nextLag,
        });
      }
    }
  }
  return paths;
}

/** Bounded, cycle-safe 1..3-hop traversal over active causal/temporal edges and hyperedges. */
export function traverseCausalGraph(input: CausalTraversalInput): CausalTraversalResult {
  if (!causalBdiEnabled(input.env)) {
    return {
      enabled: false,
      startEntityId: input.startEntityId,
      paths: [],
      excludedEdgeCount: 0,
      excludedHyperedgeCount: 0,
    };
  }

  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const hopLimit = Math.max(
    1,
    Math.min(MAX_CAUSAL_HOPS, Math.floor(input.maxHops ?? MAX_CAUSAL_HOPS))
  );
  const minConfidence = clamp01(input.minConfidence ?? 0.05);
  const direction = input.direction ?? 'downstream';
  const { links, excludedEdgeCount, excludedHyperedgeCount } = extractCausalLinks(
    input.edges,
    input.hyperedges ?? [],
    nowMs
  );

  const dirs: ReadonlyArray<'downstream' | 'upstream'> =
    direction === 'both' ? ['downstream', 'upstream'] : [direction];
  const paths = dirs
    .flatMap((dir) => walkDirection(input.startEntityId, dir, links, hopLimit, minConfidence))
    .sort((a, b) => b.confidence - a.confidence || a.hops - b.hops);

  log.info(
    {
      startEntityId: input.startEntityId,
      direction,
      hopLimit,
      pathCount: paths.length,
      excludedEdgeCount,
    },
    'CAUSAL_TRAVERSAL_COMPLETED'
  );
  return {
    enabled: true,
    startEntityId: input.startEntityId,
    paths,
    excludedEdgeCount,
    excludedHyperedgeCount,
  };
}

/** REMI-style counterfactual simulation tracing bounded 3-hop effects & modifiable levers. */
export function simulateCounterfactual(
  input: CounterfactualSimulationInput
): CounterfactualSimulationResult {
  const delta = clampUnit(input.delta);
  if (!causalBdiEnabled(input.env)) {
    return {
      enabled: false,
      sourceEntityId: input.sourceEntityId,
      delta,
      effects: [],
      modifiableLevers: [],
      excludedEdgeCount: 0,
      excludedHyperedgeCount: 0,
      epistemicFraming: 'hypothesized',
    };
  }

  const traversal = traverseCausalGraph({
    startEntityId: input.sourceEntityId,
    edges: input.edges,
    hyperedges: input.hyperedges,
    direction: input.direction ?? 'downstream',
    maxHops: input.maxHops,
    minConfidence: input.minConfidence,
    nowIso: input.nowIso,
    env: input.env,
  });

  const grouped = new Map<string, CausalPath[]>();
  const leverMap = new Map<string, ModifiableLever>();
  for (const path of traversal.paths) {
    const key = `${path.direction}:${path.targetEntityId}`;
    grouped.set(key, [...(grouped.get(key) ?? []), path]);
    for (const step of path.steps) {
      if (step.modifiableByCaller && step.edgeId && !leverMap.has(step.edgeId)) {
        leverMap.set(step.edgeId, {
          entityId: step.fromEntityId,
          edgeId: step.edgeId,
          polarity: step.polarity,
          confidence: path.confidence,
          lagDays: step.lagDays,
        });
      }
    }
  }

  const effects: CounterfactualEffect[] = [...grouped.values()].map((group) => {
    const best = group[0]!;
    const weighted = group.reduce((sum, p) => sum + delta * p.netPolarity * p.confidence, 0);
    const boundedDelta = round4(clampUnit(weighted));
    const lags = group.map((p) => p.totalLagDays);
    const edgeIds = new Set<string>();
    const hyperedgeIds = new Set<string>();
    const claimIds = new Set<string>();
    for (const p of group) {
      for (const s of p.steps) {
        if (s.edgeId) edgeIds.add(s.edgeId);
        if (s.hyperedgeId) hyperedgeIds.add(s.hyperedgeId);
        for (const cid of s.supportingClaimIds) claimIds.add(cid);
      }
    }
    return {
      entityId: best.targetEntityId,
      direction: best.direction,
      expectedDelta: boundedDelta,
      netDirection: boundedDelta >= 0 ? 'increase' : 'decrease',
      confidence: best.confidence,
      minHops: Math.min(...group.map((p) => p.hops)),
      lagWindowDays: { minDays: Math.min(...lags), maxDays: Math.max(...lags) },
      supportingEdgeIds: [...edgeIds].sort(),
      supportingHyperedgeIds: [...hyperedgeIds].sort(),
      provenanceClaimIds: [...claimIds].sort(),
      epistemicFraming: 'hypothesized',
    };
  });

  effects.sort(
    (a, b) => Math.abs(b.expectedDelta) - Math.abs(a.expectedDelta) || b.confidence - a.confidence
  );
  const modifiableLevers = [...leverMap.values()].sort((a, b) => b.confidence - a.confidence);
  log.info(
    {
      sourceEntityId: input.sourceEntityId,
      effectCount: effects.length,
      leverCount: modifiableLevers.length,
    },
    'COUNTERFACTUAL_SIMULATED'
  );
  return {
    enabled: true,
    sourceEntityId: input.sourceEntityId,
    delta,
    effects,
    modifiableLevers,
    excludedEdgeCount: traversal.excludedEdgeCount,
    excludedHyperedgeCount: traversal.excludedHyperedgeCount,
    epistemicFraming: 'hypothesized',
  };
}

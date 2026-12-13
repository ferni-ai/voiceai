/**
 * Pure bi-temporal filtering, visibility filtering, and bounded 2-hop ego-graph
 * expansion helpers for `ego-graph-loader.ts` (PR 4.1, Wave 4).
 *
 * Zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ego-graph-filter
 */

import type { EntityId, OntologyDomain, SensitivityTier } from '../domain/primitives.js';
import {
  EGO_SNAPSHOT_MAX_EDGES,
  EGO_SNAPSHOT_MAX_ENTITIES,
  EGO_SNAPSHOT_MAX_HYPEREDGES,
  EGO_SNAPSHOT_MAX_PREDICTIONS,
  type EgoSnapshotEdge,
  type EgoSnapshotEntity,
  type EgoSnapshotHyperedge,
  type EgoTemporalBounds,
} from './ego-snapshot.js';

export interface EgoVisibilityContext {
  readonly domain: OntologyDomain;
  readonly sensitivity: SensitivityTier;
  readonly kind: 'entity' | 'edge' | 'hyperedge' | 'prediction';
  readonly id: string;
}

/** Optional Wave-3 persona visibility predicate port (zero coupling to Wave 3). */
export type VisibilityFilter = (item: EgoVisibilityContext) => boolean;

export interface EgoGraphBounds {
  readonly maxSeeds?: number;
  readonly maxHop1Nodes?: number;
  readonly maxHop2Nodes?: number;
  readonly maxNodes?: number;
  readonly maxEdges?: number;
  readonly maxHyperedges?: number;
  readonly maxPredictions?: number;
  readonly timeBudgetMs?: number;
}

export interface ResolvedEgoBounds {
  readonly maxSeeds: number;
  readonly maxHop1Nodes: number;
  readonly maxHop2Nodes: number;
  readonly maxNodes: number;
  readonly maxEdges: number;
  readonly maxHyperedges: number;
  readonly maxPredictions: number;
  readonly timeBudgetMs: number;
}

export function resolveEgoBounds(bounds?: EgoGraphBounds): ResolvedEgoBounds {
  const clamp = (val: number | undefined, def: number, cap: number): number =>
    val !== undefined && Number.isFinite(val) && val > 0 ? Math.min(Math.trunc(val), cap) : def;
  return {
    maxSeeds: clamp(bounds?.maxSeeds, 12, 32),
    maxHop1Nodes: clamp(bounds?.maxHop1Nodes, 60, EGO_SNAPSHOT_MAX_ENTITIES),
    maxHop2Nodes: clamp(bounds?.maxHop2Nodes, 140, EGO_SNAPSHOT_MAX_ENTITIES),
    maxNodes: clamp(bounds?.maxNodes, EGO_SNAPSHOT_MAX_ENTITIES, EGO_SNAPSHOT_MAX_ENTITIES),
    maxEdges: clamp(bounds?.maxEdges, EGO_SNAPSHOT_MAX_EDGES, EGO_SNAPSHOT_MAX_EDGES),
    maxHyperedges: clamp(
      bounds?.maxHyperedges,
      EGO_SNAPSHOT_MAX_HYPEREDGES,
      EGO_SNAPSHOT_MAX_HYPEREDGES
    ),
    maxPredictions: clamp(
      bounds?.maxPredictions,
      EGO_SNAPSHOT_MAX_PREDICTIONS,
      EGO_SNAPSHOT_MAX_PREDICTIONS
    ),
    timeBudgetMs: clamp(bounds?.timeBudgetMs, 100, 1000),
  };
}

/** Bi-temporal point-in-time check: excludes retracted, future, and expired records. */
export function isTemporalActiveAt(
  temporal: EgoTemporalBounds,
  asOfMs: number,
  includeHistoricalAtAsOf = true
): boolean {
  if (temporal.supersededAt !== null && temporal.validTo === null) return false;
  if (temporal.validFrom !== null && Date.parse(temporal.validFrom) > asOfMs) return false;
  if (temporal.validTo !== null && Date.parse(temporal.validTo) < asOfMs) return false;
  if (temporal.supersededAt !== null && !includeHistoricalAtAsOf) return false;
  return true;
}

export function isEntityVisible(entity: EgoSnapshotEntity, filter?: VisibilityFilter): boolean {
  if (!filter) return true;
  return entity.domains.some((domain) =>
    filter({ domain, sensitivity: entity.sensitivity, kind: 'entity', id: entity.id })
  );
}

export interface ExpandedTwoHopGraph {
  readonly seeds: readonly EntityId[];
  readonly hopByEntityId: Map<EntityId, number>;
  readonly entities: readonly EgoSnapshotEntity[];
  readonly edges: readonly EgoSnapshotEdge[];
  readonly hyperedges: readonly EgoSnapshotHyperedge[];
  readonly truncatedByBudget: boolean;
}

export function expandTwoHops(
  allEntities: readonly EgoSnapshotEntity[],
  allEdges: readonly EgoSnapshotEdge[],
  allHyperedges: readonly EgoSnapshotHyperedge[],
  requestedSeeds: readonly EntityId[],
  bounds: ResolvedEgoBounds,
  startMs: number
): ExpandedTwoHopGraph {
  const byId = new Map<EntityId, EgoSnapshotEntity>();
  for (const entity of allEntities) byId.set(entity.id, entity);

  const sortedBySalience = [...allEntities].sort((a, b) => {
    const d =
      b.salience.baseImportance +
      b.salience.emotionalWeight -
      (a.salience.baseImportance + a.salience.emotionalWeight);
    return d !== 0 ? d : a.id.localeCompare(b.id);
  });

  const seeds: EntityId[] = [];
  const seen = new Set<EntityId>();
  for (const id of requestedSeeds) {
    if (byId.has(id) && !seen.has(id) && seeds.length < bounds.maxSeeds) {
      seen.add(id);
      seeds.push(id);
    }
  }
  if (seeds.length === 0) {
    for (const entity of sortedBySalience) {
      if (seeds.length >= bounds.maxSeeds) break;
      seen.add(entity.id);
      seeds.push(entity.id);
    }
  }

  const hopByEntityId = new Map<EntityId, number>();
  for (const id of seeds) hopByEntityId.set(id, 0);

  const adj = new Map<EntityId, Array<{ readonly neighbor: EntityId; readonly weight: number }>>();
  const addNeighbor = (u: EntityId, v: EntityId, weight: number): void => {
    if (u === v || !byId.has(u) || !byId.has(v)) return;
    let list = adj.get(u);
    if (!list) {
      list = [];
      adj.set(u, list);
    }
    list.push({ neighbor: v, weight });
  };

  for (const edge of allEdges) {
    const w = edge.strength * edge.beliefMean;
    addNeighbor(edge.sourceId, edge.targetId, w);
    addNeighbor(edge.targetId, edge.sourceId, w);
  }
  for (const hyp of allHyperedges) {
    for (let i = 0; i < hyp.roles.length; i++) {
      for (let j = i + 1; j < hyp.roles.length; j++) {
        addNeighbor(hyp.roles[i].entityId, hyp.roles[j].entityId, hyp.beliefMean * 0.7);
        addNeighbor(hyp.roles[j].entityId, hyp.roles[i].entityId, hyp.beliefMean * 0.7);
      }
    }
  }

  let truncatedByBudget = false;
  const expandLayer = (frontier: readonly EntityId[], hop: number, cap: number): EntityId[] => {
    if (performance.now() - startMs > bounds.timeBudgetMs) {
      truncatedByBudget = true;
      return [];
    }
    const candidates = new Map<EntityId, number>();
    for (const u of frontier) {
      for (const { neighbor, weight } of adj.get(u) ?? []) {
        if (hopByEntityId.has(neighbor)) continue;
        const prev = candidates.get(neighbor) ?? 0;
        if (weight > prev) candidates.set(neighbor, weight);
      }
    }
    const ordered = [...candidates.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    );
    const added: EntityId[] = [];
    for (const [id] of ordered) {
      if (added.length >= cap || hopByEntityId.size >= bounds.maxNodes) break;
      hopByEntityId.set(id, hop);
      added.push(id);
    }
    return added;
  };

  const hop1 = expandLayer(seeds, 1, bounds.maxHop1Nodes);
  expandLayer(hop1, 2, bounds.maxHop2Nodes);

  if (requestedSeeds.length === 0) {
    for (const entity of sortedBySalience) {
      if (hopByEntityId.size >= bounds.maxNodes) break;
      if (!hopByEntityId.has(entity.id)) hopByEntityId.set(entity.id, 2);
    }
  }

  const entities = [...hopByEntityId.keys()]
    .map((id) => byId.get(id))
    .filter((e): e is EgoSnapshotEntity => e !== undefined);
  const edges = allEdges
    .filter((edge) => hopByEntityId.has(edge.sourceId) && hopByEntityId.has(edge.targetId))
    .sort(
      (a, b) => b.strength * b.beliefMean - a.strength * a.beliefMean || a.id.localeCompare(b.id)
    )
    .slice(0, bounds.maxEdges);
  const hyperedges = allHyperedges
    .filter((hyp) => hyp.roles.some((r) => hopByEntityId.has(r.entityId)))
    .sort((a, b) => b.beliefMean - a.beliefMean || a.id.localeCompare(b.id))
    .slice(0, bounds.maxHyperedges);

  return { seeds, hopByEntityId, entities, edges, hyperedges, truncatedByBudget };
}

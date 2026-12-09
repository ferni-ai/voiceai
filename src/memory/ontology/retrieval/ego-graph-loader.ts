/**
 * Bounded 2-hop ego-graph loader with single-doc `ego_v2` snapshot fast-path,
 * bi-temporal `asOf` filtering, forgotten/retracted/low-confidence exclusion,
 * and optional Wave-3 `visibilityFilter` predicate port (PR 4.1, Wave 4).
 *
 * Pure orchestration over ports: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ego-graph-loader
 */

import { isTerminalPredictionStatus } from '../domain/prediction.js';
import type { EntityId } from '../domain/primitives.js';
import type { EgoSnapshotStore } from '../ports/ego-snapshot-store.js';
import type { OntologyGraphStore, OntologyPredictionStore } from '../ports/graph-store.js';
import type { OntologyEntityStore } from '../ports/ontology-store.js';
import {
  expandTwoHops,
  isEntityVisible,
  isTemporalActiveAt,
  resolveEgoBounds,
  type EgoGraphBounds,
  type EgoVisibilityContext,
  type VisibilityFilter,
} from './ego-graph-filter.js';
import {
  projectEdgeToSnapshot,
  projectEntityToSnapshot,
  projectHyperedgeToSnapshot,
  projectPredictionToSnapshot,
  type EgoSnapshotEdge,
  type EgoSnapshotEntity,
  type EgoSnapshotHyperedge,
  type EgoSnapshotPrediction,
} from './ego-snapshot.js';

export {
  isTemporalActiveAt,
  type EgoGraphBounds,
  type EgoVisibilityContext,
  type VisibilityFilter,
};

export interface LoadEgoGraphOptions {
  readonly seedEntityIds?: readonly EntityId[];
  readonly asOf?: Date | string;
  readonly minConfidence?: number;
  readonly minForgetGeneration?: number;
  readonly bounds?: EgoGraphBounds;
  readonly visibilityFilter?: VisibilityFilter;
  readonly preferSnapshot?: boolean;
  readonly includeHistoricalAtAsOf?: boolean;
}

export interface EgoGraphLoaderDeps {
  readonly entityStore?: OntologyEntityStore;
  readonly graphStore?: OntologyGraphStore;
  readonly predictionStore?: OntologyPredictionStore;
  readonly snapshotStore?: EgoSnapshotStore;
}

export interface LoadedEgoGraph {
  readonly source: 'snapshot' | 'live_2hop';
  readonly asOfIso: string;
  readonly forgetGeneration: number;
  readonly seedEntityIds: readonly EntityId[];
  readonly hopByEntityId: ReadonlyMap<EntityId, number>;
  readonly entities: readonly EgoSnapshotEntity[];
  readonly edges: readonly EgoSnapshotEdge[];
  readonly hyperedges: readonly EgoSnapshotHyperedge[];
  readonly predictions: readonly EgoSnapshotPrediction[];
  readonly truncatedByBudget: boolean;
  readonly elapsedMs: number;
}

const DEFAULT_MIN_CONFIDENCE = 0.25;

/**
 * Loads a bounded 2-hop ego-graph via single-doc `ego_v2` snapshot fast-path when fresh,
 * falling back to bounded live port reads from `OntologyEntityStore`/`OntologyGraphStore`.
 */
export async function loadEgoGraph(
  deps: EgoGraphLoaderDeps,
  userId: string,
  opts: LoadEgoGraphOptions = {}
): Promise<LoadedEgoGraph> {
  const startMs = performance.now();
  const asOfDate =
    opts.asOf instanceof Date ? opts.asOf : opts.asOf ? new Date(opts.asOf) : new Date();
  const asOfMs = asOfDate.getTime();
  const asOfIso = asOfDate.toISOString();
  const minConfidence = opts.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
  const minForgetGeneration = opts.minForgetGeneration ?? 0;
  const includeHistorical = opts.includeHistoricalAtAsOf ?? true;
  const bounds = resolveEgoBounds(opts.bounds);
  const filter = opts.visibilityFilter;

  let source: 'snapshot' | 'live_2hop' = 'live_2hop';
  let forgetGeneration = 0;
  let rawEntities: EgoSnapshotEntity[] = [];
  let rawEdges: EgoSnapshotEdge[] = [];
  let rawHyperedges: EgoSnapshotHyperedge[] = [];
  let rawPredictions: EgoSnapshotPrediction[] = [];

  if (opts.preferSnapshot !== false && deps.snapshotStore) {
    const snap = await deps.snapshotStore.getSnapshot(userId);
    if (snap && snap.forgetGeneration >= minForgetGeneration) {
      source = 'snapshot';
      forgetGeneration = snap.forgetGeneration;
      rawEntities = [...snap.entities];
      rawEdges = [...snap.edges];
      rawHyperedges = [...snap.hyperedges];
      rawPredictions = [...snap.predictions];
    }
  }

  if (source === 'live_2hop') {
    if (!deps.entityStore || !deps.graphStore) {
      return {
        source,
        asOfIso,
        forgetGeneration,
        seedEntityIds: [],
        hopByEntityId: new Map(),
        entities: [],
        edges: [],
        hyperedges: [],
        predictions: [],
        truncatedByBudget: false,
        elapsedMs: performance.now() - startMs,
      };
    }
    const [entities, edges, hyperedges, predictions] = await Promise.all([
      deps.entityStore.listByUser(userId, {
        includeForgotten: false,
        includeMerged: false,
        limit: 500,
      }),
      deps.graphStore.listEdges(userId, { includeForgotten: false, limit: 600 }),
      deps.graphStore.listHyperedges(userId, { includeForgotten: false, limit: 300 }),
      deps.predictionStore
        ? deps.predictionStore.listByUser(userId, { includeForgotten: false, limit: 100 })
        : Promise.resolve([]),
    ]);
    rawEntities = entities
      .filter((e) => e.forgottenAt === null && e.mergedIntoId === null)
      .map(projectEntityToSnapshot);
    rawEdges = edges.filter((e) => e.forgottenAt === null).map(projectEdgeToSnapshot);
    rawHyperedges = hyperedges
      .filter((h) => h.forgottenAt === null)
      .map(projectHyperedgeToSnapshot);
    rawPredictions = predictions
      .filter((p) => p.forgottenAt === null)
      .map(projectPredictionToSnapshot);
  }

  const visibleEntities = rawEntities.filter((e) => isEntityVisible(e, filter));
  const activeEdges = rawEdges.filter(
    (edge) =>
      edge.beliefMean >= minConfidence &&
      isTemporalActiveAt(edge.temporal, asOfMs, includeHistorical) &&
      (!filter ||
        filter({ domain: edge.domain, sensitivity: edge.sensitivity, kind: 'edge', id: edge.id }))
  );
  const activeHyperedges = rawHyperedges.filter(
    (hyp) =>
      hyp.lifecycle !== 'cancelled' &&
      hyp.beliefMean >= minConfidence &&
      isTemporalActiveAt(hyp.temporal, asOfMs, includeHistorical) &&
      (!filter ||
        filter({
          domain: hyp.domain,
          sensitivity: hyp.sensitivity,
          kind: 'hyperedge',
          id: hyp.id,
        }))
  );

  const expanded = expandTwoHops(
    visibleEntities,
    activeEdges,
    activeHyperedges,
    opts.seedEntityIds ?? [],
    bounds,
    startMs
  );

  const hypIds = new Set(expanded.hyperedges.map((h) => h.id));
  const predictions = rawPredictions
    .filter(
      (pred) =>
        !isTerminalPredictionStatus(pred.status) &&
        pred.confidence >= minConfidence &&
        (!filter ||
          filter({
            domain: pred.domain,
            sensitivity: pred.sensitivity,
            kind: 'prediction',
            id: pred.id,
          })) &&
        (pred.targetEntityIds.some((id) => expanded.hopByEntityId.has(id)) ||
          pred.targetHyperedgeIds.some((id) => hypIds.has(id)) ||
          (Date.parse(pred.targetWindow.startAt) <= asOfMs &&
            Date.parse(pred.targetWindow.endAt) >= asOfMs))
    )
    .sort((a, b) => b.confidence * b.urgency - a.confidence * a.urgency || a.id.localeCompare(b.id))
    .slice(0, bounds.maxPredictions);

  return {
    source,
    asOfIso,
    forgetGeneration,
    seedEntityIds: expanded.seeds,
    hopByEntityId: expanded.hopByEntityId,
    entities: expanded.entities,
    edges: expanded.edges,
    hyperedges: expanded.hyperedges,
    predictions,
    truncatedByBudget: expanded.truncatedByBudget,
    elapsedMs: performance.now() - startMs,
  };
}

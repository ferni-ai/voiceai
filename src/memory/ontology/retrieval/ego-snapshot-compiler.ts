/**
 * Compiler for `ontology_snapshots/ego_v2` (PR 4.1, Wave 4).
 *
 * Reads active entities, edges, hyperedges, and predictions through pure ports,
 * enforces hard cardinality bounds (<= 200 nodes, <= 600 edges, <= 200 hyperedges,
 * <= 50 predictions) and the strict <= 100 KB UTF-8 byte budget via deterministic pruning.
 *
 * Zero Firestore imports (memory-purity invariant). Zero PII in logs.
 *
 * @module memory/ontology/retrieval/ego-snapshot-compiler
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { isTerminalPredictionStatus, type OntologyPrediction } from '../domain/prediction.js';
import { ONTOLOGY_SCHEMA_VERSION, type EntityId } from '../domain/primitives.js';
import type { EgoSnapshotStore } from '../ports/ego-snapshot-store.js';
import type { OntologyGraphStore, OntologyPredictionStore } from '../ports/graph-store.js';
import type { OntologyEntityStore } from '../ports/ontology-store.js';
import { isValidMemberUserId } from '../use-cases/entity-redirect.js';
import {
  EGO_SNAPSHOT_DOC_ID,
  EGO_SNAPSHOT_MAX_BYTES,
  EGO_SNAPSHOT_MAX_EDGES,
  EGO_SNAPSHOT_MAX_ENTITIES,
  EGO_SNAPSHOT_MAX_HYPEREDGES,
  EGO_SNAPSHOT_MAX_PREDICTIONS,
  projectEdgeToSnapshot,
  projectEntityToSnapshot,
  projectHyperedgeToSnapshot,
  projectPredictionToSnapshot,
  type EgoSnapshotEdge,
  type EgoSnapshotEntity,
  type EgoSnapshotHyperedge,
  type EgoSnapshotPrediction,
  type EgoSnapshotV2,
} from './ego-snapshot.js';

const log = createLogger({ module: 'ontology-ego-compiler' });

export interface CompileEgoSnapshotDeps {
  readonly entityStore: OntologyEntityStore;
  readonly graphStore: OntologyGraphStore;
  readonly predictionStore?: OntologyPredictionStore;
  readonly snapshotStore?: EgoSnapshotStore;
}

export interface CompileEgoSnapshotOptions {
  readonly forgetGeneration?: number;
  readonly maxEntities?: number;
  readonly maxEdges?: number;
  readonly maxHyperedges?: number;
  readonly maxPredictions?: number;
  readonly maxBytes?: number;
  readonly minConfidence?: number;
  readonly persist?: boolean;
  readonly now?: Date;
  readonly env?: Env;
}

export type CompileEgoSnapshotResult =
  | { readonly ok: true; readonly snapshot: EgoSnapshotV2; readonly persisted: boolean }
  | { readonly ok: false; readonly reason: 'disabled' | 'not_member' | 'erased' };

function measurePayloadBytes(snapshot: Omit<EgoSnapshotV2, 'id'>): number {
  return Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
}

function pruneToByteBudget(
  userId: string,
  compiledAt: string,
  forgetGeneration: number,
  entitiesIn: EgoSnapshotEntity[],
  edgesIn: EgoSnapshotEdge[],
  hyperedgesIn: EgoSnapshotHyperedge[],
  predictionsIn: EgoSnapshotPrediction[],
  maxBytes: number
): EgoSnapshotV2 {
  let entities = entitiesIn;
  let edges = edgesIn;
  let hyperedges = hyperedgesIn;
  let predictions = predictionsIn;

  const build = (byteSize: number): Omit<EgoSnapshotV2, 'id'> => ({
    v: ONTOLOGY_SCHEMA_VERSION,
    userId,
    compiledAt,
    forgetGeneration,
    entities,
    edges,
    hyperedges,
    predictions,
    byteSize,
  });

  for (let pass = 0; pass < 16; pass++) {
    const estimated = measurePayloadBytes(build(maxBytes));
    if (estimated <= maxBytes) {
      const exact = measurePayloadBytes(build(estimated));
      return { id: EGO_SNAPSHOT_DOC_ID, ...build(Math.min(exact, maxBytes)) };
    }
    if (hyperedges.length > 10) {
      hyperedges = hyperedges.slice(0, Math.floor(hyperedges.length * 0.75));
    } else if (edges.length > 20) {
      edges = edges.slice(0, Math.floor(edges.length * 0.75));
    } else if (predictions.length > 5) {
      predictions = predictions.slice(0, Math.floor(predictions.length * 0.75));
    } else if (entities.length > 10) {
      entities = entities.slice(0, Math.floor(entities.length * 0.75));
      const kept = new Set<EntityId>(entities.map((e) => e.id));
      edges = edges.filter((e) => kept.has(e.sourceId) && kept.has(e.targetId));
    } else {
      break;
    }
  }

  const finalSize = Math.min(measurePayloadBytes(build(0)), maxBytes);
  return { id: EGO_SNAPSHOT_DOC_ID, ...build(finalSize) };
}

/**
 * Compiles a bounded `ontology_snapshots/ego_v2` snapshot from canonical ontology stores.
 * Strict no-op (zero reads/writes) when `EGO_GRAPH_RETRIEVAL` is off.
 */
export async function compileEgoSnapshot(
  deps: CompileEgoSnapshotDeps,
  userId: string,
  opts: CompileEgoSnapshotOptions = {}
): Promise<CompileEgoSnapshotResult> {
  const env = opts.env ?? process.env;
  if (!flagOn('EGO_GRAPH_RETRIEVAL', env)) return { ok: false, reason: 'disabled' };
  if (!isValidMemberUserId(userId)) return { ok: false, reason: 'not_member' };

  const maxEntities = Math.min(opts.maxEntities ?? EGO_SNAPSHOT_MAX_ENTITIES, EGO_SNAPSHOT_MAX_ENTITIES);
  const maxEdges = Math.min(opts.maxEdges ?? EGO_SNAPSHOT_MAX_EDGES, EGO_SNAPSHOT_MAX_EDGES);
  const maxHyperedges = Math.min(
    opts.maxHyperedges ?? EGO_SNAPSHOT_MAX_HYPEREDGES,
    EGO_SNAPSHOT_MAX_HYPEREDGES
  );
  const maxPredictions = Math.min(
    opts.maxPredictions ?? EGO_SNAPSHOT_MAX_PREDICTIONS,
    EGO_SNAPSHOT_MAX_PREDICTIONS
  );
  const maxBytes = Math.min(opts.maxBytes ?? EGO_SNAPSHOT_MAX_BYTES, EGO_SNAPSHOT_MAX_BYTES);
  const minConfidence = opts.minConfidence ?? 0.25;
  const compiledAt = (opts.now ?? new Date()).toISOString();
  const forgetGeneration = Math.max(0, Math.trunc(opts.forgetGeneration ?? 0));

  const [rawEntities, rawEdges, rawHyperedges, rawPredictions] = await Promise.all([
    deps.entityStore.listByUser(userId, { includeForgotten: false, includeMerged: false, limit: 500 }),
    deps.graphStore.listEdges(userId, { includeForgotten: false, limit: 600 }),
    deps.graphStore.listHyperedges(userId, { includeForgotten: false, limit: 300 }),
    deps.predictionStore
      ? deps.predictionStore.listByUser(userId, { includeForgotten: false, limit: 100 })
      : Promise.resolve<OntologyPrediction[]>([]),
  ]);

  const entities = rawEntities
    .filter((e) => e.forgottenAt === null && e.mergedIntoId === null)
    .sort((a, b) => {
      const diff =
        b.salience.baseImportance +
        b.salience.emotionalWeight -
        (a.salience.baseImportance + a.salience.emotionalWeight);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    })
    .slice(0, maxEntities)
    .map(projectEntityToSnapshot);

  const entityIds = new Set<EntityId>(entities.map((e) => e.id));

  const edges = rawEdges
    .filter(
      (edge) =>
        edge.forgottenAt === null &&
        !(edge.temporal.supersededAt !== null && edge.temporal.validTo === null) &&
        edge.belief.mean >= minConfidence &&
        entityIds.has(edge.sourceId) &&
        entityIds.has(edge.targetId)
    )
    .sort((a, b) => b.strength * b.belief.mean - a.strength * a.belief.mean || a.id.localeCompare(b.id))
    .slice(0, maxEdges)
    .map(projectEdgeToSnapshot);

  const hyperedges = rawHyperedges
    .filter(
      (hyp) =>
        hyp.forgottenAt === null &&
        hyp.lifecycle !== 'cancelled' &&
        !(hyp.temporal.supersededAt !== null && hyp.temporal.validTo === null) &&
        hyp.belief.mean >= minConfidence &&
        hyp.roles.some((r) => entityIds.has(r.entityId))
    )
    .sort((a, b) => {
      const cueA =
        a.cueTrigger && a.cueTrigger.firedAt === null && a.cueTrigger.cancelledAt === null ? 1 : 0;
      const cueB =
        b.cueTrigger && b.cueTrigger.firedAt === null && b.cueTrigger.cancelledAt === null ? 1 : 0;
      return cueB - cueA || b.belief.mean - a.belief.mean || a.id.localeCompare(b.id);
    })
    .slice(0, maxHyperedges)
    .map(projectHyperedgeToSnapshot);

  const predictions = rawPredictions
    .filter(
      (pred) =>
        pred.forgottenAt === null &&
        !isTerminalPredictionStatus(pred.status) &&
        pred.confidence >= minConfidence
    )
    .sort(
      (a, b) =>
        b.confidence * b.intervention.urgency - a.confidence * a.intervention.urgency ||
        a.id.localeCompare(b.id)
    )
    .slice(0, maxPredictions)
    .map(projectPredictionToSnapshot);

  const snapshot = pruneToByteBudget(
    userId,
    compiledAt,
    forgetGeneration,
    entities,
    edges,
    hyperedges,
    predictions,
    maxBytes
  );

  let persisted = false;
  if (opts.persist && deps.snapshotStore) {
    persisted = await deps.snapshotStore.saveSnapshot(userId, snapshot);
    if (!persisted) return { ok: false, reason: 'erased' };
  }

  log.info(
    {
      uid: userId,
      entityCount: snapshot.entities.length,
      edgeCount: snapshot.edges.length,
      hyperedgeCount: snapshot.hyperedges.length,
      predictionCount: snapshot.predictions.length,
      byteSize: snapshot.byteSize,
      forgetGeneration: snapshot.forgetGeneration,
      persisted,
    },
    'Compiled ego_v2 snapshot'
  );

  return { ok: true, snapshot, persisted };
}

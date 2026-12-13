/**
 * Real UTF-8 byte-budget pruner for `ontology_snapshots/ego_v2` (PR 4.1, Wave 4).
 *
 * Never clamps or forges `byteSize`: computes exact fixed-point UTF-8 JSON length of the
 * full `EgoSnapshotV2` document and progressively prunes lowest-priority items (all the
 * way to 0 if needed) until `Buffer.byteLength(JSON.stringify(snapshot), 'utf8') <= maxBytes`.
 * Returns `null` (fail-closed) if even an empty snapshot envelope exceeds `maxBytes`.
 *
 * Pure module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ego-snapshot-pruner
 */

import { ONTOLOGY_SCHEMA_VERSION, type EntityId } from '../domain/primitives.js';
import {
  EGO_SNAPSHOT_DOC_ID,
  type EgoSnapshotEdge,
  type EgoSnapshotEntity,
  type EgoSnapshotHyperedge,
  type EgoSnapshotPrediction,
  type EgoSnapshotV2,
} from './ego-snapshot-types.js';

export interface PruneSnapshotInput {
  readonly userId: string;
  readonly compiledAt: string;
  readonly forgetGeneration: number;
  readonly entities: readonly EgoSnapshotEntity[];
  readonly edges: readonly EgoSnapshotEdge[];
  readonly hyperedges: readonly EgoSnapshotHyperedge[];
  readonly predictions: readonly EgoSnapshotPrediction[];
  readonly maxBytes: number;
}

/** Exact UTF-8 byte length of the serialized `EgoSnapshotV2` document. */
export function measureSnapshotUtf8Bytes(snapshot: EgoSnapshotV2): number {
  return Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
}

function finalizeExactByteSize(base: Omit<EgoSnapshotV2, 'id' | 'byteSize'>): EgoSnapshotV2 {
  let byteSize = 0;
  for (let i = 0; i < 4; i++) {
    const candidate: EgoSnapshotV2 = { id: EGO_SNAPSHOT_DOC_ID, ...base, byteSize };
    const measured = measureSnapshotUtf8Bytes(candidate);
    if (measured === byteSize) return candidate;
    byteSize = measured;
  }
  const finalCandidate: EgoSnapshotV2 = { id: EGO_SNAPSHOT_DOC_ID, ...base, byteSize };
  const exact = measureSnapshotUtf8Bytes(finalCandidate);
  return { ...finalCandidate, byteSize: exact };
}

function shrinkCount(len: number): number {
  if (len <= 1) return 0;
  return Math.min(len - 1, Math.floor(len * 0.7));
}

/**
 * Progressively drops lowest-priority hyperedges, edges, predictions, and entities until
 * the real UTF-8 serialized size of the full `EgoSnapshotV2` is `<= maxBytes`.
 */
export function pruneSnapshotToByteBudget(input: PruneSnapshotInput): EgoSnapshotV2 | null {
  let entities = [...input.entities];
  let edges = [...input.edges];
  let hyperedges = [...input.hyperedges];
  let predictions = [...input.predictions];

  for (;;) {
    const snapshot = finalizeExactByteSize({
      v: ONTOLOGY_SCHEMA_VERSION,
      userId: input.userId,
      compiledAt: input.compiledAt,
      forgetGeneration: input.forgetGeneration,
      entities,
      edges,
      hyperedges,
      predictions,
    });
    if (snapshot.byteSize <= input.maxBytes) return snapshot;

    if (hyperedges.length > 0) {
      hyperedges = hyperedges.slice(0, shrinkCount(hyperedges.length));
    } else if (edges.length > 0) {
      edges = edges.slice(0, shrinkCount(edges.length));
    } else if (predictions.length > 0) {
      predictions = predictions.slice(0, shrinkCount(predictions.length));
    } else if (entities.length > 0) {
      entities = entities.slice(0, shrinkCount(entities.length));
      const kept = new Set<EntityId>(entities.map((e) => e.id));
      edges = edges.filter((e) => kept.has(e.sourceId) && kept.has(e.targetId));
      hyperedges = hyperedges.filter((h) => h.roles.some((r) => kept.has(r.entityId)));
      predictions = predictions.filter(
        (p) => p.targetEntityIds.length === 0 || p.targetEntityIds.some((id) => kept.has(id))
      );
    } else {
      return null;
    }
  }
}

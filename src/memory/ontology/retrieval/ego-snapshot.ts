/**
 * Strict runtime parser for `ontology_snapshots/ego_v2` (PR 4.1, Wave 4).
 * Re-exports snapshot types, bounds constants, and projectors from `./ego-snapshot-types.js`.
 *
 * Enforces BOTH `data.byteSize <= EGO_SNAPSHOT_MAX_BYTES` AND real UTF-8 serialized
 * payload byte length `<= EGO_SNAPSHOT_MAX_BYTES`.
 *
 * Pure domain/retrieval module: zero Firestore or vendor SDK imports.
 *
 * @module memory/ontology/retrieval/ego-snapshot
 */

import { ONTOLOGY_SCHEMA_VERSION, isIsoTimestamp } from '../domain/primitives.js';
import {
  parseSnapshotEdge,
  parseSnapshotEntity,
  parseSnapshotHyperedge,
  parseSnapshotList,
  parseSnapshotPrediction,
} from './ego-snapshot-parsers.js';
import { measureSnapshotUtf8Bytes } from './ego-snapshot-pruner.js';
import {
  EGO_SNAPSHOT_DOC_ID,
  EGO_SNAPSHOT_MAX_BYTES,
  EGO_SNAPSHOT_MAX_EDGES,
  EGO_SNAPSHOT_MAX_ENTITIES,
  EGO_SNAPSHOT_MAX_HYPEREDGES,
  EGO_SNAPSHOT_MAX_PREDICTIONS,
  type EgoSnapshotV2,
} from './ego-snapshot-types.js';

export * from './ego-snapshot-types.js';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const onlyKeys = (o: Obj, ks: ReadonlySet<string>): boolean =>
  Object.keys(o).every((k) => ks.has(k));
const bounded = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;

const SNAPSHOT_KEYS = new Set(
  'v userId compiledAt forgetGeneration entities edges hyperedges predictions byteSize'.split(' ')
);

/** Strict runtime parser for `ontology_snapshots/ego_v2`. Returns `null` on invalid/oversized data. */
export function toEgoSnapshotV2(docId: string, data: unknown): EgoSnapshotV2 | null {
  if (docId !== EGO_SNAPSHOT_DOC_ID || !isObj(data) || !onlyKeys(data, SNAPSHOT_KEYS)) return null;
  if (data.v !== ONTOLOGY_SCHEMA_VERSION || !bounded(data.userId, 200)) return null;
  if (!isIsoTimestamp(data.compiledAt)) return null;
  if (
    typeof data.forgetGeneration !== 'number' ||
    !Number.isSafeInteger(data.forgetGeneration) ||
    data.forgetGeneration < 0
  ) {
    return null;
  }
  if (
    typeof data.byteSize !== 'number' ||
    !Number.isSafeInteger(data.byteSize) ||
    data.byteSize < 0 ||
    data.byteSize > EGO_SNAPSHOT_MAX_BYTES
  ) {
    return null;
  }
  const entities = parseSnapshotList(data.entities, parseSnapshotEntity, EGO_SNAPSHOT_MAX_ENTITIES);
  const edges = parseSnapshotList(data.edges, parseSnapshotEdge, EGO_SNAPSHOT_MAX_EDGES);
  const hyperedges = parseSnapshotList(
    data.hyperedges,
    parseSnapshotHyperedge,
    EGO_SNAPSHOT_MAX_HYPEREDGES
  );
  const predictions = parseSnapshotList(
    data.predictions,
    parseSnapshotPrediction,
    EGO_SNAPSHOT_MAX_PREDICTIONS
  );
  if (!entities || !edges || !hyperedges || !predictions) return null;
  const parsed: EgoSnapshotV2 = {
    v: ONTOLOGY_SCHEMA_VERSION,
    id: EGO_SNAPSHOT_DOC_ID,
    userId: data.userId,
    compiledAt: data.compiledAt,
    forgetGeneration: data.forgetGeneration,
    entities,
    edges,
    hyperedges,
    predictions,
    byteSize: data.byteSize,
  };
  if (measureSnapshotUtf8Bytes(parsed) > EGO_SNAPSHOT_MAX_BYTES) {
    return null;
  }
  return parsed;
}

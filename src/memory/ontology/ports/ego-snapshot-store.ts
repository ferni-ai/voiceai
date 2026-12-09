/**
 * Pure port interface for single-doc compiled `ontology_snapshots/ego_v2` storage.
 * Zero Firestore, vendor SDK, or infrastructure imports (memory-purity invariant).
 *
 * Implemented by `adapters/firestore/ego-snapshot-store.ts` in production and by
 * in-memory test doubles in unit tests.
 *
 * @module memory/ontology/ports/ego-snapshot-store
 */

import type { EgoSnapshotV2 } from '../retrieval/ego-snapshot.js';

/** Storage port for pre-compiled single-document `ego_v2` call-start snapshots. */
export interface EgoSnapshotStore {
  /** Reads `bogle_users/{uid}/ontology_snapshots/ego_v2` in a single document fetch. */
  readonly getSnapshot: (userId: string) => Promise<EgoSnapshotV2 | null>;
  /** Atomically writes `ego_v2` unless the user account is erased/erasing. */
  readonly saveSnapshot: (userId: string, snapshot: EgoSnapshotV2) => Promise<boolean>;
}

/**
 * Firestore adapter for `EgoSnapshotStore` under
 * `bogle_users/{uid}/ontology_snapshots/ego_v2` (single-doc call-start loader).
 *
 * Strictly validated via `toEgoSnapshotV2`; malformed snapshots are skipped and
 * logged by opaque `{ uid, docId, reason }` only (zero PII).
 *
 * @module memory/ontology/adapters/firestore/ego-snapshot-store
 */

import type { CollectionReference, DocumentReference, Firestore } from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../../../utils/erasing-mark.js';
import { createLogger } from '../../../../utils/safe-logger.js';
import type { EgoSnapshotStore } from '../../ports/ego-snapshot-store.js';
import {
  EGO_SNAPSHOT_DOC_ID,
  toEgoSnapshotV2,
  type EgoSnapshotV2,
} from '../../retrieval/ego-snapshot.js';

const log = createLogger({ module: 'ontology-ego-snapshot-store' });
const UID_RE = /^[\w:.@+-]{1,200}$/;

function assertValidUserId(uid: string): void {
  if (!UID_RE.test(uid) || uid.includes('..')) {
    throw new Error('ontology-ego-snapshot-store: refusing an invalid user id');
  }
}

function ontologySnapshotsCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('ontology_snapshots');
}

function ontologyEgoSnapshotDoc(db: Firestore, uid: string): DocumentReference {
  return ontologySnapshotsCollection(db, uid).doc(EGO_SNAPSHOT_DOC_ID);
}

/** Strips any `undefined` keys recursively so Firestore never rejects a partial write. */
function removeUndefinedValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => removeUndefinedValue(item));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = removeUndefinedValue(v);
    }
    return out;
  }
  return value;
}

function removeUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = removeUndefinedValue(v);
  }
  return out;
}

function stripId(snapshot: EgoSnapshotV2): Omit<EgoSnapshotV2, 'id'> {
  const { id: _id, ...rest } = snapshot;
  return rest;
}

/** Creates a Firestore-backed single-doc `EgoSnapshotStore` over `db`. */
export function firestoreEgoSnapshotStore(db: Firestore): EgoSnapshotStore {
  return {
    async getSnapshot(userId) {
      assertValidUserId(userId);
      const snap = await ontologyEgoSnapshotDoc(db, userId).get();
      if (!snap.exists) return null;
      const parsed = toEgoSnapshotV2(snap.id, snap.data());
      if (!parsed) {
        log.warn(
          { uid: userId, docId: snap.id, reason: 'invalid_schema' },
          'Skipped unreadable ego_v2 snapshot'
        );
      }
      return parsed;
    },

    async saveSnapshot(userId, snapshot) {
      assertValidUserId(userId);
      const payload = stripId(snapshot);
      if (toEgoSnapshotV2(EGO_SNAPSHOT_DOC_ID, payload) === null) {
        throw new Error('ontology-ego-snapshot-store: refusing to save invalid ego_v2 snapshot');
      }
      return db.runTransaction(async (rawTx) => {
        const userSnap = await rawTx.get(db.collection('bogle_users').doc(userId));
        if (isErasedOrErasing(userSnap)) return false;
        const cleanPayload = removeUndefined(payload);
        rawTx.set(ontologyEgoSnapshotDoc(db, userId), cleanPayload);
        return true;
      });
    },
  };
}

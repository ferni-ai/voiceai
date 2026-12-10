/**
 * Firestore adapter for `DreamRunsStore` under `bogle_users/{uid}/dream_runs/{runId}`.
 *
 * Every stored document passes through the strict zero-PII `toDreamRunRecord` parser;
 * malformed or extra-field documents are skipped and logged by opaque `{ uid, runId, reason }`
 * only — zero raw names, transcripts, summaries, claim values, or error messages.
 *
 * Registered in `erase-user-record.ts` and `user-records-export.ts` (verified by PR 2.2 + PR 5.1 tests).
 *
 * @module intelligence/dreaming/adapters/firestore/dream-runs-store
 */

import type {
  CollectionReference,
  DocumentReference,
  Firestore,
  Query,
} from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../../../utils/erasing-mark.js';
import { createLogger } from '../../../../utils/safe-logger.js';
import {
  isValidDreamRunId,
  toDreamRunRecord,
  type DreamRunRecord,
} from '../../domain/dream-types.js';
import type {
  DreamRunsStore,
  DreamRunsTransaction,
  ListDreamRunsOptions,
} from '../../ports/dream-ports.js';

const log = createLogger({ module: 'dream-runs-store' });

const UID_RE = /^[\w:.@+-]{1,200}$/;
const DEFAULT_LIST_LIMIT = 100;

function assertValidUserId(uid: string): void {
  if (!UID_RE.test(uid) || uid.includes('..')) {
    throw new Error('dream-runs-store: refusing an invalid user id');
  }
}

function assertValidRunId(runId: string): void {
  if (!isValidDreamRunId(runId)) {
    throw new Error('dream-runs-store: refusing an invalid dream run id');
  }
}

export function dreamRunsCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('dream_runs');
}

export function dreamRunDoc(db: Firestore, uid: string, runId: string): DocumentReference {
  assertValidRunId(runId);
  return dreamRunsCollection(db, uid).doc(runId);
}

function parseDoc(uid: string, doc: { id: string; data: () => unknown }): DreamRunRecord | null {
  const parsed = toDreamRunRecord(doc.id, doc.data());
  if (!parsed) {
    log.warn(
      { uid, runId: doc.id, reason: 'invalid_schema' },
      'Skipped unreadable dream run record'
    );
  }
  return parsed;
}

function toStoredPayload(record: DreamRunRecord): Omit<DreamRunRecord, 'runId'> {
  const { runId: _runId, ...rest } = record;
  return rest;
}

/** Creates a Firestore-backed `DreamRunsStore` over `db`. */
export function firestoreDreamRunsStore(db: Firestore): DreamRunsStore {
  return {
    async getById(userId, runId) {
      assertValidUserId(userId);
      assertValidRunId(runId);
      const snap = await dreamRunDoc(db, userId, runId).get();
      return snap.exists ? parseDoc(userId, snap) : null;
    },

    async listRecent(userId, opts: ListDreamRunsOptions = {}) {
      assertValidUserId(userId);
      const limit =
        opts.limit !== undefined && opts.limit > 0
          ? Math.min(opts.limit, DEFAULT_LIST_LIMIT)
          : DEFAULT_LIST_LIMIT;
      let q = dreamRunsCollection(db, userId) as Query;
      if (opts.cadence) q = q.where('cadence', '==', opts.cadence);
      const snap = await q.limit(DEFAULT_LIST_LIMIT).get();
      const parsed: DreamRunRecord[] = [];
      for (const doc of snap.docs) {
        const record = parseDoc(userId, doc);
        if (record) parsed.push(record);
      }
      parsed.sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
      return parsed.slice(0, limit);
    },

    async runTransaction<T>(fn: (tx: DreamRunsTransaction) => Promise<T>): Promise<T> {
      return db.runTransaction(async (rawTx) => {
        const tx: DreamRunsTransaction = {
          async isAccountErased(userId) {
            assertValidUserId(userId);
            const userSnap = await rawTx.get(db.collection('bogle_users').doc(userId));
            return isErasedOrErasing(userSnap);
          },

          async getById(userId, runId) {
            assertValidUserId(userId);
            assertValidRunId(runId);
            const snap = await rawTx.get(dreamRunDoc(db, userId, runId));
            return snap.exists ? parseDoc(userId, snap) : null;
          },

          save(userId, record) {
            assertValidUserId(userId);
            assertValidRunId(record.runId);
            const payload = toStoredPayload(record);
            if (toDreamRunRecord(record.runId, payload) === null) {
              throw new Error('dream-runs-store: refusing to save invalid dream run record');
            }
            rawTx.set(dreamRunDoc(db, userId, record.runId), payload);
          },
        };
        return fn(tx);
      });
    },
  };
}

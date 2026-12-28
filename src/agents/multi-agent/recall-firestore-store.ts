/**
 * The recall store on Firestore: the collections the live pipeline writes
 * (moved out of memory-recall-hook.ts).
 *
 * @module agents/multi-agent/recall-firestore-store
 */

import type { VectorRecallStore } from '../../memory/recall/stored-fact-vectors.js';
import { snapshotTopics } from '../../memory/recall/forget-every-reader.js';
import {
  FACT_DOC_ID,
  firestoreFactVectorStore,
  firestoreSaidStore,
  oneStoreWholeRecallOn,
  WHOLE_STORE_FACTS,
  type SaidStore,
} from '../../memory/index.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';

/** Reads the collections the live pipeline writes. Plain queries, but for nearest (a vector index). */
export const firestoreRecallStore: VectorRecallStore = {
  // Null when unreadable: the snapshot then fails closed (session-recall.ts). With
  // FORGET_EVERY_READER the read is shared with the other readers (forget-every-reader.ts).
  forgotten: async (userId) => snapshotTopics(userId),
  async facts(userId) {
    const db = getFirestoreDb();
    if (!db) return [];
    const facts = db.collection('bogle_users').doc(userId).collection('dynamic_facts');
    // Newest first: an unordered limit loaded an arbitrary 300 of a user's
    // facts (2,024 for one test user). Facts without a date fall back to it.
    const newest = await facts.orderBy('extractedAt', 'desc').limit(300).get();
    const snap = newest.docs.length > 0 ? newest : await facts.limit(300).get();
    return snap.docs.map((d) => ({ ...d.data(), [FACT_DOC_ID]: d.id }));
  },
  async canonicalFacts(userId) {
    const db = getFirestoreDb();
    if (!db) return [];
    const facts = db.collection('bogle_users').doc(userId).collection('facts');
    // Newest confirmed first so users with >500 claims do not lose recent facts
    // to arbitrary document-ID ordering; falls back for legacy docs lacking lastConfirmedAt.
    // ONE_STORE_WHOLE_RECALL: every claim (up to 2,000), not the 500 last confirmed
    const limit = oneStoreWholeRecallOn() ? WHOLE_STORE_FACTS : 500;
    const newest = await facts.orderBy('lastConfirmedAt', 'desc').limit(limit).get();
    const snap = newest.docs.length > 0 ? newest : await facts.limit(limit).get();
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  },
  // RECALL_VECTOR_INDEX: the stored facts nearest a turn's meaning, however old.
  async nearest(userId, queryVector, k) {
    const db = getFirestoreDb();
    if (!db) return [];
    const snap = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('dynamic_facts')
      .findNearest({
        vectorField: 'embedding',
        queryVector,
        limit: k,
        distanceMeasure: 'COSINE',
        distanceResultField: '_d',
      })
      .get();
    return snap.docs.map((d) => ({ ...d.data(), [FACT_DOC_ID]: d.id }));
  },
  factVectors() {
    const db = getFirestoreDb();
    return db ? firestoreFactVectorStore(db, cleanForFirestore) : undefined;
  },
  async summaries(userId) {
    const db = getFirestoreDb();
    if (!db) return [];
    const snap = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('summaries')
      .orderBy('timestamp', 'desc')
      .limit(5)
      .get();
    return snap.docs.map((d) => d.data());
  },
};

/** Earlier calls, word for word (RECALL_EVERY_CALL). */
export function saidStore(): SaidStore | undefined {
  const db = getFirestoreDb();
  return db ? firestoreSaidStore(db, cleanForFirestore) : undefined;
}

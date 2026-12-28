/**
 * Firestore side of what the caller sees and changes about what Ferni
 * remembers (memory/recall/memory-control.ts): bogle_users/{uid}/dynamic_facts
 * and Wave-2 canonical bogle_users/{uid}/facts, always the caller's own, by path.
 *
 * @module memory/storage/memory-control-store
 */
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { bumpForgetGeneration } from '../adapters/firestore/forgotten-store.js';
import {
  firestoreForgetStore,
  forgottenTopicsOrNull,
  removeIndexCopies,
  withoutDerivedCopies,
} from '../recall/forget.js';
import { RECALL_READS, type MemoryControlStore } from '../recall/memory-control.js';
import {
  canonicalToLegacyData,
  listCanonicalKnownFactsFromRoot,
  type CanonicalKnownFact,
} from './canonical-fact-read.js';
import {
  buildReplacementCanonicalClaim,
  canonicalForgetPatch,
  canonicalSupersedePatch,
  CanonicalScanIncompleteError,
  findMatchingCanonicalDocsInCollection,
} from './canonical-fact-sync.js';

const facts = (userId: string): FirebaseFirestore.CollectionReference | null => {
  const db = getFirestoreDb();
  return db ? db.collection('bogle_users').doc(userId).collection('dynamic_facts') : null;
};

const canonicalFacts = (userId: string): FirebaseFirestore.CollectionReference | null => {
  const db = getFirestoreDb();
  return db ? db.collection('bogle_users').doc(userId).collection('facts') : null;
};

/** Copies of one fact found at most (one fact is rarely stored more than a few times). */
const MAX_COPIES = 50;

const log = createLogger({ module: 'MemoryControlStore' });

/**
 * The canonical docs for these facts. Throws CanonicalScanIncompleteError (logged, counts
 * only) when the scan stopped at its cap: the callers run this before any write, so a
 * capped match writes nothing and is never answered as done.
 */
async function canonicalMatches(
  userId: string,
  entries: ReadonlyArray<{ id: string; data: Record<string, unknown> }>
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const { matches, complete } = await findMatchingCanonicalDocsInCollection(
    canonicalFacts(userId),
    entries
  );
  if (!complete) {
    log.warn({ matched: matches.length }, 'Canonical fact scan hit its cap; nothing written');
    throw new CanonicalScanIncompleteError(matches.length);
  }
  return matches;
}

/** Each wrong fact as stored: from dynamic_facts when there, else from the canonical facts. */
async function readWrongFacts(
  col: FirebaseFirestore.CollectionReference,
  ccol: FirebaseFirestore.CollectionReference | null,
  wrongIds: readonly string[]
): Promise<{
  dynamicWrongIds: string[];
  wrongEntries: Array<{ id: string; data: Record<string, unknown> }>;
}> {
  const dynamicWrongIds: string[] = [];
  const wrongEntries: Array<{ id: string; data: Record<string, unknown> }> = [];
  for (const wrongId of wrongIds) {
    const ddoc = await col.doc(wrongId).get();
    if (ddoc.exists) {
      dynamicWrongIds.push(wrongId);
      wrongEntries.push({ id: wrongId, data: ddoc.data() ?? {} });
    } else if (ccol) {
      const cdoc = await ccol.doc(wrongId).get();
      if (cdoc.exists) {
        wrongEntries.push({ id: wrongId, data: cdoc.data() ?? {} });
      }
    }
  }
  return { dynamicWrongIds, wrongEntries };
}

export function listCanonicalKnownFacts(
  userRoot: FirebaseFirestore.DocumentReference,
  forgotten: readonly string[],
  nowMs?: number
): Promise<CanonicalKnownFact[]> {
  return listCanonicalKnownFactsFromRoot(userRoot, forgotten, nowMs);
}

export const firestoreMemoryControlStore: MemoryControlStore = {
  forgotten: (userId) => forgottenTopicsOrNull(userId),
  async facts(userId) {
    const col = facts(userId);
    if (!col) return [];
    const newest = await col.orderBy('extractedAt', 'desc').limit(RECALL_READS).get();
    const snap = newest.docs.length > 0 ? newest : await col.limit(RECALL_READS).get();
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  },
  async fact(userId, id) {
    const col = facts(userId);
    if (col) {
      const doc = await col.doc(id).get();
      if (doc.exists) return doc.data() ?? null;
    }
    const ccol = canonicalFacts(userId);
    if (!ccol) return null;
    const cdoc = await ccol.doc(id).get();
    return cdoc.exists ? canonicalToLegacyData(id, cdoc.data() ?? {}) : null;
  },
  async copies(userId, data) {
    const col = facts(userId);
    if (!col) return [];
    const snap = await col
      .where('entityName', '==', data.entityName ?? null)
      .where('key', '==', data.key ?? null)
      .where('value', '==', data.value ?? null)
      .limit(MAX_COPIES)
      .get();
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  },
  async forget(userId, id, data, at) {
    const db = getFirestoreDb();
    const isCanonicalOnly = data._canonicalDocId === id;
    const matchedCanonical = await canonicalMatches(userId, [{ id, data }]);
    if (!isCanonicalOnly && matchedCanonical.length === 0) {
      await firestoreForgetStore.markForgotten(
        userId,
        [{ collection: 'dynamic_facts', id, data }],
        at
      );
      return true;
    }
    // Nothing matched: no write and no generation bump, so the caller is not told it was forgotten
    if (!db || matchedCanonical.length === 0) return false;
    const user = db.collection('bogle_users').doc(userId);
    const batch = db.batch();
    if (!isCanonicalOnly) {
      const when = typeof data.forgottenAt === 'string' ? data.forgottenAt : at;
      batch.update(
        user.collection('dynamic_facts').doc(id),
        cleanForFirestore({
          forgottenAt: when,
          syncedToSpanner: false,
          ...withoutDerivedCopies(),
        })
      );
    }
    for (const c of matchedCanonical) {
      batch.update(
        user.collection('facts').doc(c.id),
        cleanForFirestore(canonicalForgetPatch(c.data, at))
      );
    }
    await batch.commit();
    if (!isCanonicalOnly) {
      await removeIndexCopies(userId, [id]);
    }
    await bumpForgetGeneration(db, userId);
    return true;
  },
  async correct(userId, wrongIds, right, at) {
    const db = getFirestoreDb();
    const col = facts(userId);
    const ccol = canonicalFacts(userId);
    if (!db || !col) throw new Error('Fact store unavailable');

    const { dynamicWrongIds, wrongEntries } = await readWrongFacts(col, ccol, wrongIds);
    const matchedCanonical = await canonicalMatches(userId, wrongEntries);
    // Nothing to correct: write nothing, not even the right fact, and leave the generation alone
    if (dynamicWrongIds.length === 0 && matchedCanonical.length === 0) return false;
    const replacementClaim =
      matchedCanonical.length > 0
        ? buildReplacementCanonicalClaim(matchedCanonical, right, at)
        : null;

    const batch = db.batch();
    batch.create(col.doc(right.id), right.data);
    for (const wrongId of dynamicWrongIds) {
      batch.update(col.doc(wrongId), {
        forgottenAt: at,
        correctedBy: right.id,
        syncedToSpanner: false,
        ...withoutDerivedCopies(),
      });
    }
    if (ccol) {
      for (const c of matchedCanonical) {
        batch.update(
          ccol.doc(c.id),
          cleanForFirestore(canonicalSupersedePatch(c.data, right.id, at))
        );
      }
      if (replacementClaim) {
        batch.set(ccol.doc(right.id), cleanForFirestore({ ...replacementClaim }));
      }
    }
    await batch.commit();
    await removeIndexCopies(userId, dynamicWrongIds);
    await bumpForgetGeneration(db, userId);
    return true;
  },
};

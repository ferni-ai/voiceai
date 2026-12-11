/**
 * Firestore adapter for `OntologyConceptStore`:
 * - Global k-anonymous MKB registry: `ontology_mkb/epochs/epoch_{n}/{conceptId}`
 * - User-custom concepts: `bogle_users/{uid}/ontology_concepts/{conceptId}`
 *
 * Strictly confined to `src/memory/ontology/adapters/firestore/` (memory-purity).
 * Every stored document passes through `toOntologyConcept`; malformed docs are skipped
 * and logged by opaque `{ scope, conceptId, reason }` only (zero PII in logs).
 *
 * @module memory/ontology/adapters/firestore/concept-store
 */

import type {
  CollectionReference,
  DocumentReference,
  Firestore,
  Query,
} from '@google-cloud/firestore';
import { createLogger } from '../../../../utils/safe-logger.js';
import { toOntologyConcept, type OntologyConcept } from '../../domain/concept.js';
import { isValidOntologyId, type ConceptId } from '../../domain/primitives.js';
import type {
  ListConceptsOptions,
  OntologyConceptStore,
  OntologyConceptWriteBatch,
} from '../../ports/concept-store.js';

const log = createLogger({ module: 'ontology-concept-store' });

const UID_RE = /^[\w:.@+-]{1,200}$/;
const DEFAULT_LIST_LIMIT = 500;
const DEFAULT_EPOCH = 1;

function assertValidUserId(uid: string): void {
  if (!UID_RE.test(uid) || uid.includes('..')) {
    throw new Error('ontology-concept-store: refusing an invalid user id');
  }
}

function assertValidConceptId(id: string): void {
  if (!isValidOntologyId(id)) {
    throw new Error('ontology-concept-store: refusing an invalid concept id');
  }
}

function epochCollectionName(epoch: number): string {
  const safeEpoch = Number.isSafeInteger(epoch) && epoch >= 1 ? epoch : DEFAULT_EPOCH;
  return `epoch_${safeEpoch}`;
}

function globalMkbConceptsCollection(db: Firestore, epoch = DEFAULT_EPOCH): CollectionReference {
  return db.collection('ontology_mkb').doc('epochs').collection(epochCollectionName(epoch));
}

function globalMkbConceptDoc(
  db: Firestore,
  id: ConceptId,
  epoch = DEFAULT_EPOCH
): DocumentReference {
  assertValidConceptId(id);
  return globalMkbConceptsCollection(db, epoch).doc(id);
}

function userConceptsCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('ontology_concepts');
}

function userConceptDoc(db: Firestore, uid: string, id: ConceptId): DocumentReference {
  assertValidConceptId(id);
  return userConceptsCollection(db, uid).doc(id);
}

function parseDoc(
  scope: 'global_mkb' | 'user_custom',
  doc: { id: string; data: () => unknown }
): OntologyConcept | null {
  const parsed = toOntologyConcept(doc.id, doc.data());
  if (!parsed) {
    log.warn(
      { scope, conceptId: doc.id, reason: 'invalid_schema' },
      'Skipped unreadable ontology concept'
    );
  }
  return parsed;
}

function parseDocs(
  scope: 'global_mkb' | 'user_custom',
  docs: ReadonlyArray<{ id: string; data: () => unknown }>,
  opts: ListConceptsOptions
): OntologyConcept[] {
  const out: OntologyConcept[] = [];
  for (const doc of docs) {
    const parsed = parseDoc(scope, doc);
    if (!parsed) continue;
    if (opts.lifecycle && parsed.lifecycle !== opts.lifecycle) continue;
    if (!opts.includeMerged && parsed.mergedIntoConceptId !== null) continue;
    out.push(parsed);
  }
  return out;
}

function toStoredPayload(concept: OntologyConcept): Omit<OntologyConcept, 'id'> {
  const { id: _id, ...rest } = concept;
  if (toOntologyConcept(concept.id, rest) === null) {
    throw new Error('ontology-concept-store: refusing to save invalid ontology concept');
  }
  return rest;
}

/** Creates a Firestore-backed `OntologyConceptStore` over `db`. */
export function firestoreOntologyConceptStore(db: Firestore): OntologyConceptStore {
  return {
    async getGlobalConcept(id, epoch = DEFAULT_EPOCH) {
      assertValidConceptId(id);
      const snap = await globalMkbConceptDoc(db, id, epoch).get();
      if (!snap.exists) return null;
      return parseDoc('global_mkb', snap);
    },

    async listGlobalConcepts(opts: ListConceptsOptions = {}) {
      const epoch = opts.epoch ?? DEFAULT_EPOCH;
      const limit =
        opts.limit !== undefined && opts.limit > 0
          ? Math.min(opts.limit, DEFAULT_LIST_LIMIT)
          : DEFAULT_LIST_LIMIT;
      let q = globalMkbConceptsCollection(db, epoch) as Query;
      if (opts.lifecycle) q = q.where('lifecycle', '==', opts.lifecycle);
      const snap = await q.limit(limit).get();
      return parseDocs('global_mkb', snap.docs, opts);
    },

    async saveGlobalConcept(concept) {
      if (concept.scope !== 'global_mkb' || concept.ownerUserId !== null) {
        throw new Error('ontology-concept-store: global store accepts only global_mkb concepts');
      }
      assertValidConceptId(concept.id);
      const payload = toStoredPayload(concept);
      const ref = globalMkbConceptDoc(db, concept.id, concept.schemaEpoch);
      await db.runTransaction(async (tx) => {
        tx.set(ref, payload);
        return Promise.resolve();
      });
    },

    async getUserConcept(userId, id) {
      assertValidUserId(userId);
      assertValidConceptId(id);
      const snap = await userConceptDoc(db, userId, id).get();
      if (!snap.exists) return null;
      return parseDoc('user_custom', snap);
    },

    async listUserConcepts(userId, opts: ListConceptsOptions = {}) {
      assertValidUserId(userId);
      const limit =
        opts.limit !== undefined && opts.limit > 0
          ? Math.min(opts.limit, DEFAULT_LIST_LIMIT)
          : DEFAULT_LIST_LIMIT;
      let q = userConceptsCollection(db, userId) as Query;
      if (opts.lifecycle) q = q.where('lifecycle', '==', opts.lifecycle);
      const snap = await q.limit(limit).get();
      return parseDocs('user_custom', snap.docs, opts);
    },

    async saveUserConcept(userId, concept) {
      assertValidUserId(userId);
      if (concept.scope !== 'user_custom' || concept.ownerUserId !== userId) {
        throw new Error('ontology-concept-store: user concept scope/ownerUserId mismatch');
      }
      assertValidConceptId(concept.id);
      const payload = toStoredPayload(concept);
      const ref = userConceptDoc(db, userId, concept.id);
      await db.runTransaction(async (tx) => {
        tx.set(ref, payload);
        return Promise.resolve();
      });
    },

    async runBatch(fn) {
      const writes: Array<{ ref: DocumentReference; payload: Omit<OntologyConcept, 'id'> }> = [];
      const batch: OntologyConceptWriteBatch = {
        saveGlobal(concept) {
          if (concept.scope !== 'global_mkb' || concept.ownerUserId !== null) {
            throw new Error('ontology-concept-store: global batch write requires global_mkb scope');
          }
          assertValidConceptId(concept.id);
          writes.push({
            ref: globalMkbConceptDoc(db, concept.id, concept.schemaEpoch),
            payload: toStoredPayload(concept),
          });
        },
        saveUser(userId, concept) {
          assertValidUserId(userId);
          if (concept.scope !== 'user_custom' || concept.ownerUserId !== userId) {
            throw new Error('ontology-concept-store: user batch write scope/ownerUserId mismatch');
          }
          assertValidConceptId(concept.id);
          writes.push({
            ref: userConceptDoc(db, userId, concept.id),
            payload: toStoredPayload(concept),
          });
        },
      };
      await fn(batch);
      if (writes.length === 0) return;
      await db.runTransaction(async (tx) => {
        for (const item of writes) {
          tx.set(item.ref, item.payload);
        }
        return Promise.resolve();
      });
    },
  };
}

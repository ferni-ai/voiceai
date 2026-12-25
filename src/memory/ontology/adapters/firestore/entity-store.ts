/**
 * Firestore adapter for `OntologyEntityStore` under `bogle_users/{uid}/ontology_entities`.
 *
 * The ONLY module in `src/memory/ontology/` permitted to import `@google-cloud/firestore`
 * (memory-purity invariant). Every stored document passes through the strict `toOntologyEntity`
 * parser; malformed documents are skipped and logged by opaque `{ uid, entityId, reason }` only
 * (zero names, aliases, values, or quotes in logs).
 *
 * @module memory/ontology/adapters/firestore/entity-store
 */

import type {
  CollectionReference,
  DocumentReference,
  Firestore,
  Query,
} from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../../../utils/erasing-mark.js';
import { createLogger } from '../../../../utils/safe-logger.js';
import { toOntologyEntity, type OntologyEntity } from '../../domain/entity.js';
import { isValidOntologyId, type EntityId } from '../../domain/primitives.js';
import type {
  ListEntitiesOptions,
  OntologyEntityStore,
  OntologyEntityTransaction,
} from '../../ports/ontology-store.js';

const log = createLogger({ module: 'ontology-entity-store' });

const UID_RE = /^[\w:.@+-]{1,200}$/;
const DEFAULT_LIST_LIMIT = 500;

function assertValidUserId(uid: string): void {
  if (!UID_RE.test(uid) || uid.includes('..')) {
    throw new Error('ontology-entity-store: refusing an invalid user id');
  }
}

function assertValidEntityId(id: string): void {
  if (!isValidOntologyId(id)) {
    throw new Error('ontology-entity-store: refusing an invalid entity id');
  }
}

export function ontologyEntitiesCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('ontology_entities');
}

export function ontologyEntityDoc(db: Firestore, uid: string, id: EntityId): DocumentReference {
  assertValidEntityId(id);
  return ontologyEntitiesCollection(db, uid).doc(id);
}

function parseDoc(uid: string, doc: { id: string; data: () => unknown }): OntologyEntity | null {
  const parsed = toOntologyEntity(doc.id, doc.data());
  if (!parsed) {
    log.warn(
      { uid, entityId: doc.id, reason: 'invalid_schema' },
      'Skipped unreadable ontology entity'
    );
  }
  return parsed;
}

function parseDocs(
  uid: string,
  docs: ReadonlyArray<{ id: string; data: () => unknown }>
): OntologyEntity[] {
  const out: OntologyEntity[] = [];
  for (const doc of docs) {
    const parsed = parseDoc(uid, doc);
    if (parsed) out.push(parsed);
  }
  return out;
}

function pickCanonicalKeyMatch(matches: readonly OntologyEntity[]): OntologyEntity | null {
  if (matches.length === 0) return null;
  const active = matches.find(
    (entity) => entity.mergedIntoId === null && entity.forgottenAt === null
  );
  return active ?? matches[0] ?? null;
}

function toStoredPayload(entity: OntologyEntity): Omit<OntologyEntity, 'id'> {
  const { id: _id, ...rest } = entity;
  return rest;
}

/** Creates a Firestore-backed `OntologyEntityStore` over `db`. */
export function firestoreOntologyEntityStore(db: Firestore): OntologyEntityStore {
  return {
    async getById(userId, id) {
      assertValidUserId(userId);
      assertValidEntityId(id);
      const snap = await ontologyEntityDoc(db, userId, id).get();
      if (!snap.exists) return null;
      return parseDoc(userId, snap);
    },

    async getByCanonicalKey(userId, canonicalKey) {
      assertValidUserId(userId);
      const q = ontologyEntitiesCollection(db, userId)
        .where('canonicalKey', '==', canonicalKey)
        .limit(5);
      const snap = await q.get();
      return pickCanonicalKeyMatch(parseDocs(userId, snap.docs));
    },

    async listByUser(userId, opts: ListEntitiesOptions = {}) {
      assertValidUserId(userId);
      let q = ontologyEntitiesCollection(db, userId) as Query;
      if (opts.type) q = q.where('type', '==', opts.type);
      const limit =
        opts.limit !== undefined && opts.limit > 0
          ? Math.min(opts.limit, DEFAULT_LIST_LIMIT)
          : DEFAULT_LIST_LIMIT;
      const snap = await q.limit(limit).get();
      return parseDocs(userId, snap.docs).filter(
        (entity) =>
          (opts.includeMerged || entity.mergedIntoId === null) &&
          (opts.includeForgotten || entity.forgottenAt === null)
      );
    },

    async runTransaction<T>(fn: (tx: OntologyEntityTransaction) => Promise<T>): Promise<T> {
      return db.runTransaction(async (rawTx) => {
        const tx: OntologyEntityTransaction = {
          async isAccountErased(userId) {
            assertValidUserId(userId);
            const userSnap = await rawTx.get(db.collection('bogle_users').doc(userId));
            return isErasedOrErasing(userSnap);
          },

          async getById(userId, id) {
            assertValidUserId(userId);
            assertValidEntityId(id);
            const snap = await rawTx.get(ontologyEntityDoc(db, userId, id));
            if (!snap.exists) return null;
            return parseDoc(userId, snap);
          },

          async getByCanonicalKey(userId, canonicalKey) {
            assertValidUserId(userId);
            const q = ontologyEntitiesCollection(db, userId)
              .where('canonicalKey', '==', canonicalKey)
              .limit(5);
            const snap = await rawTx.get(q);
            return pickCanonicalKeyMatch(parseDocs(userId, snap.docs));
          },

          async listMergedInto(userId, targetId) {
            assertValidUserId(userId);
            assertValidEntityId(targetId);
            const q = ontologyEntitiesCollection(db, userId)
              .where('mergedIntoId', '==', targetId)
              .limit(DEFAULT_LIST_LIMIT);
            const snap = await rawTx.get(q);
            return parseDocs(userId, snap.docs);
          },

          save(userId, entity) {
            assertValidUserId(userId);
            assertValidEntityId(entity.id);
            const payload = toStoredPayload(entity);
            if (toOntologyEntity(entity.id, payload) === null) {
              throw new Error('ontology-entity-store: refusing to save invalid ontology entity');
            }
            rawTx.set(ontologyEntityDoc(db, userId, entity.id), payload);
          },
        };
        return fn(tx);
      });
    },
  };
}

/**
 * Firestore adapter for `OntologyGraphStore` under `bogle_users/{uid}/`:
 * `ontology_edges`, `ontology_hyperedges`, and `ontology_topics`.
 *
 * Every stored document passes through strict domain parsers; malformed docs are skipped
 * and logged by opaque `{ uid, docId, collection, reason }` only (zero PII).
 *
 * @module memory/ontology/adapters/firestore/graph-store
 */

import type {
  CollectionReference,
  DocumentReference,
  Firestore,
  Query,
  Transaction,
} from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../../../utils/erasing-mark.js';
import { createLogger } from '../../../../utils/safe-logger.js';
import {
  isValidOntologyId,
  type EdgeId,
  type HyperedgeId,
  type TopicId,
} from '../../domain/primitives.js';
import { toOntologyEdge, toOntologyHyperedge } from '../../domain/relationship.js';
import { toOntologyTopic } from '../../domain/topic.js';
import type {
  ListEdgesOptions,
  ListHyperedgesOptions,
  ListTopicsOptions,
  OntologyGraphStore,
  OntologyGraphTransaction,
} from '../../ports/graph-store.js';

const log = createLogger({ module: 'ontology-graph-store' });
const UID_RE = /^[\w:.@+-]{1,200}$/;
const DEFAULT_LIST_LIMIT = 500;

function assertValidUserId(uid: string): void {
  if (!UID_RE.test(uid) || uid.includes('..')) {
    throw new Error('ontology-graph-store: refusing an invalid user id');
  }
}

function assertValidDocId(id: string, kind: string): void {
  if (!isValidOntologyId(id)) {
    throw new Error(`ontology-graph-store: refusing an invalid ${kind} id`);
  }
}

export function ontologyEdgesCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('ontology_edges');
}

export function ontologyEdgeDoc(db: Firestore, uid: string, id: EdgeId): DocumentReference {
  assertValidDocId(id, 'edge');
  return ontologyEdgesCollection(db, uid).doc(id);
}

export function ontologyHyperedgesCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('ontology_hyperedges');
}

export function ontologyHyperedgeDoc(
  db: Firestore,
  uid: string,
  id: HyperedgeId
): DocumentReference {
  assertValidDocId(id, 'hyperedge');
  return ontologyHyperedgesCollection(db, uid).doc(id);
}

export function ontologyTopicsCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('ontology_topics');
}

export function ontologyTopicDoc(db: Firestore, uid: string, id: TopicId): DocumentReference {
  assertValidDocId(id, 'topic');
  return ontologyTopicsCollection(db, uid).doc(id);
}

function parseDoc<T>(
  uid: string,
  collection: string,
  doc: { id: string; data: () => unknown },
  parser: (id: string, data: unknown) => T | null
): T | null {
  const parsed = parser(doc.id, doc.data());
  if (!parsed) {
    log.warn(
      { uid, docId: doc.id, collection, reason: 'invalid_schema' },
      'Skipped unreadable ontology doc'
    );
  }
  return parsed;
}

function parseDocs<T>(
  uid: string,
  collection: string,
  docs: ReadonlyArray<{ id: string; data: () => unknown }>,
  parser: (id: string, data: unknown) => T | null
): T[] {
  const out: T[] = [];
  for (const doc of docs) {
    const parsed = parseDoc(uid, collection, doc, parser);
    if (parsed) out.push(parsed);
  }
  return out;
}

const stripId = <T extends { readonly id: string }>(doc: T): Omit<T, 'id'> => {
  const { id: _id, ...rest } = doc;
  return rest;
};

const clampLimit = (limit: number | undefined): number =>
  limit !== undefined && limit > 0 ? Math.min(limit, DEFAULT_LIST_LIMIT) : DEFAULT_LIST_LIMIT;

function createGraphTransaction(db: Firestore, rawTx: Transaction): OntologyGraphTransaction {
  return {
    async isAccountErased(userId) {
      assertValidUserId(userId);
      const userSnap = await rawTx.get(db.collection('bogle_users').doc(userId));
      return isErasedOrErasing(userSnap);
    },
    async getEdgeById(userId, id) {
      assertValidUserId(userId);
      assertValidDocId(id, 'edge');
      const snap = await rawTx.get(ontologyEdgeDoc(db, userId, id));
      return snap.exists ? parseDoc(userId, 'ontology_edges', snap, toOntologyEdge) : null;
    },
    async listEdgesBySupportingClaim(userId, claimId) {
      assertValidUserId(userId);
      assertValidDocId(claimId, 'claim');
      const snap = await rawTx.get(ontologyEdgesCollection(db, userId).limit(DEFAULT_LIST_LIMIT));
      return parseDocs(userId, 'ontology_edges', snap.docs, toOntologyEdge).filter((edge) =>
        edge.supportingClaimIds.includes(claimId)
      );
    },
    saveEdge(userId, edge) {
      assertValidUserId(userId);
      assertValidDocId(edge.id, 'edge');
      const payload = stripId(edge);
      if (toOntologyEdge(edge.id, payload) === null) {
        throw new Error('ontology-graph-store: refusing to save invalid ontology edge');
      }
      rawTx.set(ontologyEdgeDoc(db, userId, edge.id), payload);
    },
    async getHyperedgeById(userId, id) {
      assertValidUserId(userId);
      assertValidDocId(id, 'hyperedge');
      const snap = await rawTx.get(ontologyHyperedgeDoc(db, userId, id));
      return snap.exists
        ? parseDoc(userId, 'ontology_hyperedges', snap, toOntologyHyperedge)
        : null;
    },
    async listHyperedgesByEvidenceClaim(userId, claimId) {
      assertValidUserId(userId);
      assertValidDocId(claimId, 'claim');
      const snap = await rawTx.get(
        ontologyHyperedgesCollection(db, userId).limit(DEFAULT_LIST_LIMIT)
      );
      return parseDocs(userId, 'ontology_hyperedges', snap.docs, toOntologyHyperedge).filter(
        (hyp) => hyp.evidenceClaimIds.includes(claimId)
      );
    },
    saveHyperedge(userId, hyperedge) {
      assertValidUserId(userId);
      assertValidDocId(hyperedge.id, 'hyperedge');
      const payload = stripId(hyperedge);
      if (toOntologyHyperedge(hyperedge.id, payload) === null) {
        throw new Error('ontology-graph-store: refusing to save invalid ontology hyperedge');
      }
      rawTx.set(ontologyHyperedgeDoc(db, userId, hyperedge.id), payload);
    },
    async getTopicById(userId, id) {
      assertValidUserId(userId);
      assertValidDocId(id, 'topic');
      const snap = await rawTx.get(ontologyTopicDoc(db, userId, id));
      return snap.exists ? parseDoc(userId, 'ontology_topics', snap, toOntologyTopic) : null;
    },
    async getTopicBySlug(userId, slug) {
      assertValidUserId(userId);
      const snap = await rawTx.get(
        ontologyTopicsCollection(db, userId).where('slug', '==', slug).limit(5)
      );
      const matches = parseDocs(userId, 'ontology_topics', snap.docs, toOntologyTopic);
      return matches.find((t) => t.forgottenAt === null) ?? matches[0] ?? null;
    },
    saveTopic(userId, topic) {
      assertValidUserId(userId);
      assertValidDocId(topic.id, 'topic');
      const payload = stripId(topic);
      if (toOntologyTopic(topic.id, payload) === null) {
        throw new Error('ontology-graph-store: refusing to save invalid ontology topic');
      }
      rawTx.set(ontologyTopicDoc(db, userId, topic.id), payload);
    },
  };
}

/** Creates a Firestore-backed `OntologyGraphStore` over `db`. */
export function firestoreOntologyGraphStore(db: Firestore): OntologyGraphStore {
  return {
    async getEdgeById(userId, id) {
      assertValidUserId(userId);
      assertValidDocId(id, 'edge');
      const snap = await ontologyEdgeDoc(db, userId, id).get();
      return snap.exists ? parseDoc(userId, 'ontology_edges', snap, toOntologyEdge) : null;
    },
    async listEdges(userId, opts: ListEdgesOptions = {}) {
      assertValidUserId(userId);
      const snap = await ontologyEdgesCollection(db, userId).limit(DEFAULT_LIST_LIMIT).get();
      return parseDocs(userId, 'ontology_edges', snap.docs, toOntologyEdge)
        .filter(
          (edge) =>
            (opts.includeForgotten || edge.forgottenAt === null) &&
            (!opts.view || edge.views.includes(opts.view)) &&
            (!opts.entityId || edge.sourceId === opts.entityId || edge.targetId === opts.entityId)
        )
        .slice(0, clampLimit(opts.limit));
    },
    async listEdgesBySupportingClaim(userId, claimId) {
      assertValidUserId(userId);
      assertValidDocId(claimId, 'claim');
      const snap = await ontologyEdgesCollection(db, userId).limit(DEFAULT_LIST_LIMIT).get();
      return parseDocs(userId, 'ontology_edges', snap.docs, toOntologyEdge).filter((edge) =>
        edge.supportingClaimIds.includes(claimId)
      );
    },
    async getHyperedgeById(userId, id) {
      assertValidUserId(userId);
      assertValidDocId(id, 'hyperedge');
      const snap = await ontologyHyperedgeDoc(db, userId, id).get();
      return snap.exists
        ? parseDoc(userId, 'ontology_hyperedges', snap, toOntologyHyperedge)
        : null;
    },
    async listHyperedges(userId, opts: ListHyperedgesOptions = {}) {
      assertValidUserId(userId);
      let q = ontologyHyperedgesCollection(db, userId) as Query;
      if (opts.lifecycle) q = q.where('lifecycle', '==', opts.lifecycle);
      const snap = await q.limit(DEFAULT_LIST_LIMIT).get();
      return parseDocs(userId, 'ontology_hyperedges', snap.docs, toOntologyHyperedge)
        .filter(
          (hyp) =>
            (opts.includeForgotten || hyp.forgottenAt === null) &&
            (!opts.entityId || hyp.roles.some((r) => r.entityId === opts.entityId))
        )
        .slice(0, clampLimit(opts.limit));
    },
    async listHyperedgesByEvidenceClaim(userId, claimId) {
      assertValidUserId(userId);
      assertValidDocId(claimId, 'claim');
      const snap = await ontologyHyperedgesCollection(db, userId).limit(DEFAULT_LIST_LIMIT).get();
      return parseDocs(userId, 'ontology_hyperedges', snap.docs, toOntologyHyperedge).filter(
        (hyp) => hyp.evidenceClaimIds.includes(claimId)
      );
    },
    async getTopicById(userId, id) {
      assertValidUserId(userId);
      assertValidDocId(id, 'topic');
      const snap = await ontologyTopicDoc(db, userId, id).get();
      return snap.exists ? parseDoc(userId, 'ontology_topics', snap, toOntologyTopic) : null;
    },
    async getTopicBySlug(userId, slug) {
      assertValidUserId(userId);
      const snap = await ontologyTopicsCollection(db, userId)
        .where('slug', '==', slug)
        .limit(5)
        .get();
      const matches = parseDocs(userId, 'ontology_topics', snap.docs, toOntologyTopic);
      return matches.find((t) => t.forgottenAt === null) ?? matches[0] ?? null;
    },
    async listTopics(userId, opts: ListTopicsOptions = {}) {
      assertValidUserId(userId);
      let q = ontologyTopicsCollection(db, userId) as Query;
      if (opts.domain) q = q.where('domain', '==', opts.domain);
      const snap = await q.limit(DEFAULT_LIST_LIMIT).get();
      return parseDocs(userId, 'ontology_topics', snap.docs, toOntologyTopic)
        .filter((topic) => opts.includeForgotten || topic.forgottenAt === null)
        .slice(0, clampLimit(opts.limit));
    },
    async runTransaction<T>(fn: (tx: OntologyGraphTransaction) => Promise<T>): Promise<T> {
      return db.runTransaction(async (rawTx) => fn(createGraphTransaction(db, rawTx)));
    },
  };
}

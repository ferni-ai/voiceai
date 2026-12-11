/**
 * Firestore adapter for `OntologyPredictionStore` under `bogle_users/{uid}/ontology_predictions`.
 *
 * Every stored document passes through the strict `toOntologyPrediction` parser;
 * malformed documents are skipped and logged by opaque `{ uid, predictionId, reason }` only
 * (zero summaries, rationales, framing hints, or quotes in logs).
 *
 * @module memory/ontology/adapters/firestore/prediction-store
 */

import type {
  CollectionReference,
  DocumentReference,
  Firestore,
  Query,
} from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../../../utils/erasing-mark.js';
import { createLogger } from '../../../../utils/safe-logger.js';
import { isValidOntologyId, type PredictionId } from '../../domain/primitives.js';
import { toOntologyPrediction, type OntologyPrediction } from '../../domain/prediction.js';
import type {
  ListPredictionsOptions,
  OntologyPredictionStore,
  OntologyPredictionTransaction,
} from '../../ports/graph-store.js';

const log = createLogger({ module: 'ontology-prediction-store' });

const UID_RE = /^[\w:.@+-]{1,200}$/;
const DEFAULT_LIST_LIMIT = 500;

function assertValidUserId(uid: string): void {
  if (!UID_RE.test(uid) || uid.includes('..')) {
    throw new Error('ontology-prediction-store: refusing an invalid user id');
  }
}

function assertValidDocId(id: string, kind: string): void {
  if (!isValidOntologyId(id)) {
    throw new Error(`ontology-prediction-store: refusing an invalid ${kind} id`);
  }
}

export function ontologyPredictionsCollection(db: Firestore, uid: string): CollectionReference {
  assertValidUserId(uid);
  return db.collection('bogle_users').doc(uid).collection('ontology_predictions');
}

export function ontologyPredictionDoc(
  db: Firestore,
  uid: string,
  id: PredictionId
): DocumentReference {
  assertValidDocId(id, 'prediction');
  return ontologyPredictionsCollection(db, uid).doc(id);
}

function parseDoc(
  uid: string,
  doc: { id: string; data: () => unknown }
): OntologyPrediction | null {
  const parsed = toOntologyPrediction(doc.id, doc.data());
  if (!parsed) {
    log.warn(
      { uid, predictionId: doc.id, reason: 'invalid_schema' },
      'Skipped unreadable ontology prediction'
    );
  }
  return parsed;
}

function parseDocs(
  uid: string,
  docs: ReadonlyArray<{ id: string; data: () => unknown }>
): OntologyPrediction[] {
  const out: OntologyPrediction[] = [];
  for (const doc of docs) {
    const parsed = parseDoc(uid, doc);
    if (parsed) out.push(parsed);
  }
  return out;
}

function toStoredPayload(prediction: OntologyPrediction): Omit<OntologyPrediction, 'id'> {
  const { id: _id, ...rest } = prediction;
  return rest;
}

/** Creates a Firestore-backed `OntologyPredictionStore` over `db`. */
export function firestoreOntologyPredictionStore(db: Firestore): OntologyPredictionStore {
  return {
    async getById(userId, id) {
      assertValidUserId(userId);
      assertValidDocId(id, 'prediction');
      const snap = await ontologyPredictionDoc(db, userId, id).get();
      return snap.exists ? parseDoc(userId, snap) : null;
    },

    async listByUser(userId, opts: ListPredictionsOptions = {}) {
      assertValidUserId(userId);
      let q = ontologyPredictionsCollection(db, userId) as Query;
      if (opts.kind) q = q.where('kind', '==', opts.kind);
      if (opts.status) q = q.where('status', '==', opts.status);
      const snap = await q.limit(DEFAULT_LIST_LIMIT).get();
      const filtered = parseDocs(userId, snap.docs).filter(
        (pred) =>
          (opts.includeForgotten || pred.forgottenAt === null) &&
          (!opts.entityId || pred.targetEntityIds.includes(opts.entityId))
      );
      const limit =
        opts.limit !== undefined && opts.limit > 0
          ? Math.min(opts.limit, DEFAULT_LIST_LIMIT)
          : DEFAULT_LIST_LIMIT;
      return filtered.slice(0, limit);
    },

    async listByEvidenceClaim(userId, claimId) {
      assertValidUserId(userId);
      assertValidDocId(claimId, 'claim');
      const snap = await ontologyPredictionsCollection(db, userId).limit(DEFAULT_LIST_LIMIT).get();
      return parseDocs(userId, snap.docs).filter((pred) => pred.evidenceClaimIds.includes(claimId));
    },

    async runTransaction<T>(fn: (tx: OntologyPredictionTransaction) => Promise<T>): Promise<T> {
      return db.runTransaction(async (rawTx) => {
        const tx: OntologyPredictionTransaction = {
          async isAccountErased(userId) {
            assertValidUserId(userId);
            const userSnap = await rawTx.get(db.collection('bogle_users').doc(userId));
            return isErasedOrErasing(userSnap);
          },

          async getById(userId, id) {
            assertValidUserId(userId);
            assertValidDocId(id, 'prediction');
            const snap = await rawTx.get(ontologyPredictionDoc(db, userId, id));
            return snap.exists ? parseDoc(userId, snap) : null;
          },

          async listByEvidenceClaim(userId, claimId) {
            assertValidUserId(userId);
            assertValidDocId(claimId, 'claim');
            const snap = await rawTx.get(
              ontologyPredictionsCollection(db, userId).limit(DEFAULT_LIST_LIMIT)
            );
            return parseDocs(userId, snap.docs).filter((pred) =>
              pred.evidenceClaimIds.includes(claimId)
            );
          },

          save(userId, prediction) {
            assertValidUserId(userId);
            assertValidDocId(prediction.id, 'prediction');
            const payload = toStoredPayload(prediction);
            if (toOntologyPrediction(prediction.id, payload) === null) {
              throw new Error(
                'ontology-prediction-store: refusing to save invalid ontology prediction'
              );
            }
            rawTx.set(ontologyPredictionDoc(db, userId, prediction.id), payload);
          },
        };
        return fn(tx);
      });
    },
  };
}

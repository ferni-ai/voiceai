/**
 * bogle_users/{uid}/fact_vectors: the one store's search vectors (ONE_STORE_VECTORS), about
 * 1 KB each, read whole at call start. Derived data: a lost one is embedded again on the next call.
 *
 * @module memory/adapters/firestore/fact-vector-store
 */
import type { Firestore } from '@google-cloud/firestore';
import { isErasedOrErasing } from '../../../utils/erasing-mark.js';
import type { FactVectorStore } from '../../ports/fact-vector-store.js';

/** Writes per batch (Firestore's limit is 500). */
const BATCH = 400;

/** utils/firestore-utils.ts's, given by the caller: memory doesn't import the platform layer. */
type Clean = <T>(doc: T) => T;

export function firestoreFactVectorStore(db: Firestore, cleanForFirestore: Clean): FactVectorStore {
  const person = (userId: string) => db.collection('bogle_users').doc(userId);
  const vectors = (userId: string) => person(userId).collection('fact_vectors');
  return {
    async load(userId) {
      const snap = await vectors(userId).get();
      return snap.docs.flatMap((d) => {
        const { model, vector } = d.data();
        if (typeof model !== 'string' || !(vector instanceof Uint8Array)) return [];
        return [{ id: d.id, model, vector: Int8Array.from(vector) }];
      });
    },
    async save(userId, all) {
      for (let i = 0; i < all.length; i += BATCH) {
        const some = all.slice(i, i + BATCH);
        await db.runTransaction(async (tx) => {
          // Read in the transaction, so an erase that starts now is never written over
          if (isErasedOrErasing(await tx.get(person(userId)))) return;
          for (const { id, model, vector } of some) {
            // The bytes stay out of the cleaning, which would turn them into a plain object
            const doc = { ...cleanForFirestore({ model }), vector: Buffer.from(vector) };
            tx.set(vectors(userId).doc(id), doc);
          }
        });
      }
    },
    async remove(userId, ids) {
      for (let i = 0; i < ids.length; i += BATCH) {
        const batch = db.batch();
        for (const id of ids.slice(i, i + BATCH)) batch.delete(vectors(userId).doc(id));
        await batch.commit();
      }
    },
  };
}

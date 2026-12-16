/**
 * Shared Firestore accessor for durable Cloud Run route/service stores (L1 Platform).
 *
 * Always returns the process's shared Firestore client (respecting FIRESTORE_DATABASE)
 * in Cloud Run, development, and emulator runs, and returns any fake Firestore
 * injected via `getFirestoreDb` in unit tests. Returns null only in unmocked unit
 * tests without an emulator so legacy tests never stall on GCP metadata.
 *
 * @module services/stores/durable-firestore
 */
import { Firestore } from '@google-cloud/firestore';
import { getFirestoreDb } from '../../utils/firestore-utils.js';

export function getDurableFirestore(): Firestore | null {
  const db = getFirestoreDb();
  if (!db) return null;
  const isUnitTest =
    (Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test') &&
    !process.env.FIRESTORE_EMULATOR_HOST;
  if (isUnitTest && db instanceof Firestore) {
    return null;
  }
  return db;
}

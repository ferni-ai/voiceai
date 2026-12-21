/**
 * Shared Firestore accessor & doc-ID guard for durable Cloud Run stores (L1 Platform).
 *
 * Fail-closed outside unit tests: always returns the process's shared Firestore
 * client (respecting FIRESTORE_DATABASE) in Cloud Run, development, and emulator
 * runs, and throws if Firestore is unavailable instead of silently falling back
 * to per-instance RAM. Returns null ONLY in unmocked unit tests without an emulator.
 *
 * @module services/stores/durable-firestore
 */
import { Firestore } from '@google-cloud/firestore';
import { getFirestoreDb } from '../../utils/firestore-utils.js';

const RESERVED_DOC_ID = /^__.*__$/;
const MAX_DOC_ID_BYTES = 1500;

/** Validate a Firestore document ID against path traversal and reserved names. */
export function isValidFirestoreDocId(id: unknown): id is string {
  if (typeof id !== 'string' || id.length === 0) return false;
  if (id === '.' || id === '..' || id.includes('/')) return false;
  if (RESERVED_DOC_ID.test(id)) return false;
  return Buffer.byteLength(id, 'utf8') <= MAX_DOC_ID_BYTES;
}

/** True only inside Vitest/test runs without a Firestore emulator configured. */
export function isUnitTestWithoutEmulator(): boolean {
  return (
    (Boolean(process.env.VITEST) || process.env.NODE_ENV === 'test') &&
    !process.env.FIRESTORE_EMULATOR_HOST
  );
}

export function getDurableFirestore(): Firestore | null {
  const isUnitTest = isUnitTestWithoutEmulator();
  const db = getFirestoreDb();
  if (!db) {
    if (isUnitTest) return null;
    throw new Error('Firestore is unavailable for durable Cloud Run store');
  }
  if (isUnitTest && db instanceof Firestore) {
    return null;
  }
  return db;
}

/**
 * Durable Firestore store for GDPR data exports (`gdpr_exports/{exportId}`).
 *
 * Chunks payloads exceeding 750KB across `gdpr_exports/{exportId}/chunks/{index}`
 * using surrogate-safe 250K-char slices (<= 750KB UTF-8) written BEFORE the parent
 * doc so partial writes never expose incomplete exports. Falls back to RAM only in
 * unconfigured unit tests.
 *
 * An export lives a day: expiresAt is a Firestore Timestamp, so a TTL policy on the
 * collection can delete it, and the hourly sweep below deletes expired ones (with their
 * chunks) either way. Account deletion erases them: gdpr_exports is in ERASED_STORES
 * (services/platform/user-stores.ts).
 *
 * @module services/stores/gdpr-export-store
 */
import { Timestamp } from '@google-cloud/firestore';
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { registerInterval } from '../../utils/interval-manager.js';
import { getLogger } from '../../utils/safe-logger.js';
import { getDurableFirestore, isValidFirestoreDocId } from './durable-firestore.js';

export const GDPR_EXPORT_TTL_MS = 24 * 60 * 60 * 1000;
const GDPR_EXPORTS_COLLECTION = 'gdpr_exports';
const MAX_INLINE_BYTES = 750_000;
const CHUNK_CHAR_SIZE = 250_000;
/** Expired exports deleted per query, and at most per sweep (the next hour takes the rest) */
const SWEEP_PAGE = 100;
const SWEEP_MAX_PER_RUN = 1_000;

interface StoredExportRecord<T> {
  data: T;
  userId: string;
  expiresAt: Date;
  chunkCount: number;
}

interface FirestoreExportDoc {
  exportId: string;
  userId: string;
  status: 'ready';
  createdAt: string;
  /** A Timestamp, for a TTL policy; documents written before it are ISO strings */
  expiresAt: Timestamp | string;
  expiresAtMs: number;
  chunkCount: number;
  payloadJson?: string;
}

const fallbackExports = new Map<string, StoredExportRecord<unknown>>();

registerInterval(
  'gdpr-export-cleanup',
  () => {
    const now = new Date();
    for (const [exportId, stored] of fallbackExports) {
      if (stored.expiresAt < now) fallbackExports.delete(exportId);
    }
    void sweepExpiredGdprExports(now.getTime()).then(
      (deleted) => {
        if (deleted > 0) getLogger().info({ deleted }, 'Expired GDPR exports deleted');
      },
      (e: unknown) =>
        getLogger().warn(
          { error: e instanceof Error ? e.name : 'unknown' },
          'Expired GDPR export sweep failed'
        )
    );
  },
  60 * 60 * 1000
);

/**
 * Delete stored exports past their expiry, each with its chunks. Bounded per run; returns
 * how many went. A TTL policy on expiresAt does the same job; this does not depend on one.
 */
export async function sweepExpiredGdprExports(now = Date.now()): Promise<number> {
  const db = getDurableFirestore();
  if (!db) return 0;
  const expired = db
    .collection(GDPR_EXPORTS_COLLECTION)
    .where('expiresAtMs', '<', now)
    .limit(SWEEP_PAGE);
  let deleted = 0;
  while (deleted < SWEEP_MAX_PER_RUN) {
    // eslint-disable-next-line no-await-in-loop -- each page is read after the last is deleted
    const snap = await expired.get();
    if (snap.empty) break;
    // eslint-disable-next-line no-await-in-loop -- each page is read after the last is deleted
    await Promise.all(snap.docs.map(async (doc) => db.recursiveDelete(doc.ref)));
    deleted += snap.docs.length;
  }
  return deleted;
}

/** When a stored export expires: expiresAt (a Timestamp, or the older ISO string), else expiresAtMs */
function expiryOf(raw: Partial<FirestoreExportDoc>): Date | null {
  const { expiresAt, expiresAtMs } = raw;
  const at =
    typeof expiresAt === 'string'
      ? new Date(expiresAt)
      : typeof (expiresAt as { toDate?: unknown } | undefined)?.toDate === 'function'
        ? (expiresAt as Timestamp).toDate()
        : typeof expiresAtMs === 'number'
          ? new Date(expiresAtMs)
          : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

/** Split a string into chunks <= CHUNK_CHAR_SIZE without bisecting UTF-16 surrogate pairs. */
function splitPayloadChunks(payload: string): string[] {
  const chunks: string[] = [];
  let offset = 0;
  while (offset < payload.length) {
    let end = Math.min(offset + CHUNK_CHAR_SIZE, payload.length);
    if (end < payload.length) {
      const code = payload.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) {
        end -= 1;
      }
    }
    chunks.push(payload.slice(offset, end));
    offset = end;
  }
  return chunks;
}

export async function persistGdprExport(
  exportId: string,
  userId: string,
  data: unknown,
  createdAt: Date,
  expiresAt: Date
): Promise<void> {
  if (!isValidFirestoreDocId(exportId)) {
    throw new Error('Invalid exportId');
  }
  const db = getDurableFirestore();
  if (!db) {
    fallbackExports.set(exportId, { data, userId, expiresAt, chunkCount: 0 });
    return;
  }

  const payloadJson = JSON.stringify(data);
  const docRef = db.collection(GDPR_EXPORTS_COLLECTION).doc(exportId);
  const baseDoc: FirestoreExportDoc = {
    exportId,
    userId,
    status: 'ready',
    createdAt: createdAt.toISOString(),
    expiresAt: Timestamp.fromDate(expiresAt),
    expiresAtMs: expiresAt.getTime(),
    chunkCount: 0,
  };

  if (Buffer.byteLength(payloadJson, 'utf8') <= MAX_INLINE_BYTES) {
    await docRef.set(cleanForFirestore({ ...baseDoc, payloadJson }));
    return;
  }

  const chunks = splitPayloadChunks(payloadJson);
  const chunksCol = docRef.collection('chunks');
  // Write all chunk docs BEFORE publishing the parent doc so partial writes never expose incomplete exports.
  await Promise.all(
    chunks.map((chunk, index) =>
      chunksCol.doc(String(index)).set(cleanForFirestore({ index, data: chunk }))
    )
  );
  await docRef.set(cleanForFirestore({ ...baseDoc, chunkCount: chunks.length }));
}

export async function loadGdprExport<T>(exportId: string): Promise<StoredExportRecord<T> | null> {
  if (!isValidFirestoreDocId(exportId)) return null;
  const db = getDurableFirestore();
  if (!db) {
    return (fallbackExports.get(exportId) as StoredExportRecord<T> | undefined) ?? null;
  }

  const docRef = db.collection(GDPR_EXPORTS_COLLECTION).doc(exportId);
  const snap = await docRef.get();
  if (!snap.exists) return null;

  const raw = snap.data() as Partial<FirestoreExportDoc> | undefined;
  if (!raw?.userId) return null;
  const expiresAt = expiryOf(raw);
  if (!expiresAt) return null;

  const chunkCount = typeof raw.chunkCount === 'number' ? raw.chunkCount : 0;
  let payloadJson = raw.payloadJson;

  if (!payloadJson && chunkCount > 0) {
    const chunksCol = docRef.collection('chunks');
    const chunkSnaps = await Promise.all(
      Array.from({ length: chunkCount }, (_, index) => chunksCol.doc(String(index)).get())
    );
    const parts: string[] = [];
    for (const chunkSnap of chunkSnaps) {
      const part = (chunkSnap.data() as { data?: string } | undefined)?.data;
      if (typeof part !== 'string') return null;
      parts.push(part);
    }
    payloadJson = parts.join('');
  }

  if (!payloadJson) return null;
  return { data: JSON.parse(payloadJson) as T, userId: raw.userId, expiresAt, chunkCount };
}

export async function deleteGdprExport(exportId: string, chunkCount: number): Promise<void> {
  if (!isValidFirestoreDocId(exportId)) return;
  const db = getDurableFirestore();
  if (!db) {
    fallbackExports.delete(exportId);
    return;
  }
  const docRef = db.collection(GDPR_EXPORTS_COLLECTION).doc(exportId);
  if (chunkCount > 0) {
    const chunksCol = docRef.collection('chunks');
    await Promise.all(
      Array.from({ length: chunkCount }, (_, index) => chunksCol.doc(String(index)).delete())
    );
  }
  await docRef.delete();
}

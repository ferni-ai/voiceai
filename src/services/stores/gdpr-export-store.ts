/**
 * Durable Firestore store for GDPR data exports (`gdpr_exports/{exportId}`).
 *
 * Chunks payloads exceeding 750KB across `gdpr_exports/{exportId}/chunks/{index}`
 * using surrogate-safe 250K-char slices (<= 750KB UTF-8) written BEFORE the parent
 * doc so partial writes never expose incomplete exports. Falls back to RAM only in
 * unconfigured unit tests.
 *
 * @module services/stores/gdpr-export-store
 */
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { registerInterval } from '../../utils/interval-manager.js';
import { getDurableFirestore, isValidFirestoreDocId } from './durable-firestore.js';

export const GDPR_EXPORT_TTL_MS = 24 * 60 * 60 * 1000;
const GDPR_EXPORTS_COLLECTION = 'gdpr_exports';
const MAX_INLINE_BYTES = 750_000;
const CHUNK_CHAR_SIZE = 250_000;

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
  expiresAt: string;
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
  },
  60 * 60 * 1000
);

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
    expiresAt: expiresAt.toISOString(),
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
  if (!raw?.userId || !raw.expiresAt) return null;

  const expiresAt = new Date(raw.expiresAt);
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

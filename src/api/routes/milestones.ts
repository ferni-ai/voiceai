/**
 * Durable Milestones API Routes
 *
 * GET  /api/milestones      - List the verified user's unlocked/synced milestones
 * POST /api/milestones      - Idempotently upsert a single milestone
 * PUT  /api/milestones/:id  - Idempotently upsert a milestone by id
 * POST /api/milestones/sync - Batch-merge up to 50 client milestones on sign-in / sync
 *
 * Backed by bogle_users/{uid}/milestones; strictly requires verified Firebase auth.
 *
 * @module api/routes/milestones
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { requireAuth } from '../auth-middleware.js';
import { API_ERRORS } from '../error-messages.js';
import { parseBody, sendError, sendJSON } from '../helpers.js';
import {
  isValidMilestoneId,
  mergeMilestoneRecord,
  parseMilestoneInput,
  parseSyncBatch,
  sortMilestones,
  toMilestoneRecord,
  type MilestoneRecord,
} from './milestone-validation.js';

const log = createLogger({ module: 'MilestonesAPI' });
const MAX_READ_LIMIT = 200;

async function requireFirebaseUser(
  req: IncomingMessage,
  res: ServerResponse
): Promise<string | null> {
  const auth = await requireAuth(req, res);
  if (!auth) return null;
  if (auth.authMethod !== 'firebase' || !auth.firebaseUid) {
    sendError(res, API_ERRORS.AUTH_REQUIRED, 401);
    return null;
  }
  return auth.firebaseUid;
}

async function readObjectBody(
  req: IncomingMessage,
  res: ServerResponse
): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await parseBody<unknown>(req);
    if (
      parsed === null ||
      parsed === undefined ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed)
    ) {
      sendError(res, API_ERRORS.INVALID_REQUEST, 400);
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    if (!res.headersSent) sendError(res, API_ERRORS.INVALID_REQUEST, 400);
    return null;
  }
}

async function handleListMilestones(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const userId = await requireFirebaseUser(req, res);
  if (!userId) return;
  try {
    const db = getFirestoreDb();
    if (!db) {
      sendError(res, API_ERRORS.OPERATION_FAILED, 503);
      return;
    }
    const snap = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('milestones')
      .limit(MAX_READ_LIMIT)
      .get();
    const milestones = sortMilestones(
      snap.docs.map((doc) => toMilestoneRecord(doc.id, doc.data()))
    );
    sendJSON(res, { success: true, milestones, count: milestones.length });
  } catch (err) {
    log.error(
      { error: err instanceof Error ? err.name : 'unknown', userId },
      'Failed to list milestones'
    );
    sendError(res, API_ERRORS.OPERATION_FAILED, 500);
  }
}

async function handleUpsertMilestone(
  req: IncomingMessage,
  res: ServerResponse,
  pathId?: string
): Promise<void> {
  const userId = await requireFirebaseUser(req, res);
  if (!userId) return;
  const body = await readObjectBody(req, res);
  if (!body) return;
  const parsed = parseMilestoneInput(body, pathId);
  if (!parsed.ok) {
    sendError(res, parsed.error, 400);
    return;
  }
  try {
    const db = getFirestoreDb();
    if (!db) {
      sendError(res, API_ERRORS.OPERATION_FAILED, 503);
      return;
    }
    const ref = db
      .collection('bogle_users')
      .doc(userId)
      .collection('milestones')
      .doc(parsed.input.id);
    const snap = await ref.get();
    const existing = snap.exists
      ? toMilestoneRecord(parsed.input.id, snap.data() ?? {})
      : undefined;
    const merged = mergeMilestoneRecord(existing, parsed.input, new Date().toISOString());
    await ref.set(cleanForFirestore({ ...merged }), { merge: true });
    log.info({ milestoneId: merged.id, userId }, 'Milestone saved');
    sendJSON(res, { success: true, milestone: merged }, snap.exists ? 200 : 201);
  } catch (err) {
    log.error(
      { error: err instanceof Error ? err.name : 'unknown', userId },
      'Failed to save milestone'
    );
    sendError(res, API_ERRORS.OPERATION_FAILED, 500);
  }
}

async function handleSyncMilestones(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const userId = await requireFirebaseUser(req, res);
  if (!userId) return;
  const body = await readObjectBody(req, res);
  if (!body) return;
  const batchParsed = parseSyncBatch(body.milestones);
  if (!batchParsed.ok) {
    sendError(res, batchParsed.error, 400);
    return;
  }
  try {
    const db = getFirestoreDb();
    if (!db) {
      sendError(res, API_ERRORS.OPERATION_FAILED, 503);
      return;
    }
    const col = db.collection('bogle_users').doc(userId).collection('milestones');
    const existingSnap = await col.limit(MAX_READ_LIMIT).get();
    const mergedById = new Map<string, MilestoneRecord>();
    for (const doc of existingSnap.docs) {
      mergedById.set(doc.id, toMilestoneRecord(doc.id, doc.data()));
    }
    const nowIso = new Date().toISOString();
    const toWrite = new Map<string, MilestoneRecord>();
    for (const input of batchParsed.items) {
      const merged = mergeMilestoneRecord(mergedById.get(input.id), input, nowIso);
      mergedById.set(input.id, merged);
      toWrite.set(input.id, merged);
    }
    if (toWrite.size > 0) {
      const batch = db.batch();
      for (const [id, record] of toWrite.entries()) {
        batch.set(col.doc(id), cleanForFirestore({ ...record }), { merge: true });
      }
      await batch.commit();
    }
    const milestones = sortMilestones([...mergedById.values()]);
    log.info({ userId, synced: toWrite.size, total: milestones.length }, 'Milestones synced');
    sendJSON(res, { success: true, milestones, synced: toWrite.size, count: milestones.length });
  } catch (err) {
    log.error(
      { error: err instanceof Error ? err.name : 'unknown', userId },
      'Failed to sync milestones'
    );
    sendError(res, API_ERRORS.OPERATION_FAILED, 500);
  }
}

function decodeMilestonePathId(rawSegment: string): string | null {
  if (!rawSegment || rawSegment.includes('/')) return null;
  try {
    const decoded = decodeURIComponent(rawSegment);
    return isValidMilestoneId(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/** Route handler for /api/milestones endpoints. */
export async function handleMilestonesRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname === '/api/milestones' && req.method === 'GET') {
    await handleListMilestones(req, res);
    return true;
  }
  if (pathname === '/api/milestones' && req.method === 'POST') {
    await handleUpsertMilestone(req, res);
    return true;
  }
  if (pathname === '/api/milestones/sync' && req.method === 'POST') {
    await handleSyncMilestones(req, res);
    return true;
  }
  if (pathname.startsWith('/api/milestones/') && req.method === 'PUT') {
    const milestoneId = decodeMilestonePathId(pathname.slice('/api/milestones/'.length));
    if (!milestoneId || milestoneId === 'sync') {
      const userId = await requireFirebaseUser(req, res);
      if (!userId) return true;
      sendError(res, 'Invalid milestone id', 400);
      return true;
    }
    await handleUpsertMilestone(req, res, milestoneId);
    return true;
  }
  return false;
}

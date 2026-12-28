/**
 * Reminders API Routes
 *
 * GET    /api/reminders      - List the verified user's reminders
 * POST   /api/reminders      - Create a new reminder (matches reminder-scheduler schema)
 * PATCH  /api/reminders/:id  - Update a reminder's message, schedule, method, or status
 * DELETE /api/reminders/:id  - Delete a reminder
 *
 * Backed by bogle_users/{uid}/reminders; strictly requires verified Firebase auth.
 *
 * @module api/routes/reminders
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { requireAuth } from '../auth-middleware.js';
import { API_ERRORS } from '../error-messages.js';
import { parseBody, parsePositiveInt, sendError, sendJSON } from '../helpers.js';
import {
  checkPatchAgainstStored,
  isReservedReminderId,
  parseCreateReminderInput,
  parsePatchReminderInput,
  toReminderRecord,
} from './reminder-validation.js';

const log = createLogger({ module: 'RemindersAPI' });
const REMINDER_ID_ROUTE = /^\/api\/reminders\/([A-Za-z0-9_-]{1,200})$/;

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
    const parsed = await parseBody<Record<string, unknown>>(req);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      sendError(res, API_ERRORS.INVALID_REQUEST, 400);
      return null;
    }
    return parsed;
  } catch {
    sendError(res, API_ERRORS.INVALID_REQUEST, 400);
    return null;
  }
}

async function handleListReminders(
  req: IncomingMessage,
  res: ServerResponse,
  parsedUrl: URL
): Promise<void> {
  const userId = await requireFirebaseUser(req, res);
  if (!userId) return;
  try {
    const db = getFirestoreDb();
    if (!db) {
      sendError(res, API_ERRORS.OPERATION_FAILED, 503);
      return;
    }
    const limit = parsePositiveInt(parsedUrl.searchParams.get('limit'), 50, 100);
    const statusFilter = parsedUrl.searchParams.get('status');
    const snap = await db
      .collection('bogle_users')
      .doc(userId)
      .collection('reminders')
      .limit(200)
      .get();
    const reminders = snap.docs
      .map((d) => toReminderRecord(d.id, userId, d.data()))
      .filter((r) => !statusFilter || statusFilter === 'all' || r.status === statusFilter)
      .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
      .slice(0, limit);
    sendJSON(res, { success: true, reminders, count: reminders.length });
  } catch (err) {
    log.error(
      { error: err instanceof Error ? err.name : 'unknown', userId },
      'Failed to list reminders'
    );
    sendError(res, API_ERRORS.OPERATION_FAILED, 500);
  }
}

async function handleCreateReminder(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const userId = await requireFirebaseUser(req, res);
  if (!userId) return;
  const body = await readObjectBody(req, res);
  if (!body) return;
  const parsed = parseCreateReminderInput(userId, body);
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
    const { reminder } = parsed;
    await db
      .collection('bogle_users')
      .doc(userId)
      .collection('reminders')
      .doc(reminder.id)
      .set(cleanForFirestore({ ...reminder }));
    log.info({ reminderId: reminder.id, userId }, 'Reminder created');
    sendJSON(res, { success: true, reminder }, 201);
  } catch (err) {
    log.error(
      { error: err instanceof Error ? err.name : 'unknown', userId },
      'Failed to create reminder'
    );
    sendError(res, API_ERRORS.OPERATION_FAILED, 500);
  }
}

async function handleUpdateReminder(
  req: IncomingMessage,
  res: ServerResponse,
  reminderId: string
): Promise<void> {
  const userId = await requireFirebaseUser(req, res);
  if (!userId) return;
  const body = await readObjectBody(req, res);
  if (!body) return;
  const parsed = parsePatchReminderInput(body);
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
    const ref = db.collection('bogle_users').doc(userId).collection('reminders').doc(reminderId);
    // Read and write in one transaction so the delivery job cannot change status in between.
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { ok: false as const, status: 404, error: 'Reminder not found' };
      const stored = snap.data() ?? {};
      const check = checkPatchAgainstStored(stored, parsed.patch);
      if (!check.ok) return check;
      tx.update(ref, cleanForFirestore(parsed.patch));
      return { ok: true as const, stored };
    });
    if (!outcome.ok) {
      sendError(res, outcome.error, outcome.status);
      return;
    }
    const updated = toReminderRecord(reminderId, userId, {
      ...outcome.stored,
      ...parsed.patch,
    });
    log.info({ reminderId, userId }, 'Reminder updated');
    sendJSON(res, { success: true, reminder: updated });
  } catch (err) {
    log.error(
      { error: err instanceof Error ? err.name : 'unknown', reminderId, userId },
      'Failed to update reminder'
    );
    sendError(res, API_ERRORS.OPERATION_FAILED, 500);
  }
}

async function handleDeleteReminder(
  req: IncomingMessage,
  res: ServerResponse,
  reminderId: string
): Promise<void> {
  const userId = await requireFirebaseUser(req, res);
  if (!userId) return;
  try {
    const db = getFirestoreDb();
    if (!db) {
      sendError(res, API_ERRORS.OPERATION_FAILED, 503);
      return;
    }
    const ref = db.collection('bogle_users').doc(userId).collection('reminders').doc(reminderId);
    const snap = await ref.get();
    if (!snap.exists) {
      sendError(res, 'Reminder not found', 404);
      return;
    }
    await ref.delete();
    log.info({ reminderId, userId }, 'Reminder deleted');
    sendJSON(res, { success: true, id: reminderId });
  } catch (err) {
    log.error(
      { error: err instanceof Error ? err.name : 'unknown', reminderId, userId },
      'Failed to delete reminder'
    );
    sendError(res, API_ERRORS.OPERATION_FAILED, 500);
  }
}

/**
 * Route handler for /api/reminders endpoints.
 */
export async function handleRemindersRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (pathname === '/api/reminders' && req.method === 'GET') {
    await handleListReminders(req, res, parsedUrl);
    return true;
  }
  if (pathname === '/api/reminders' && req.method === 'POST') {
    await handleCreateReminder(req, res);
    return true;
  }
  const idMatch = pathname.match(REMINDER_ID_ROUTE);
  if (idMatch) {
    const reminderId = idMatch[1]!;
    if (req.method === 'PATCH' || req.method === 'DELETE') {
      if (isReservedReminderId(reminderId)) {
        sendError(res, 'Invalid reminder id', 400);
        return true;
      }
      if (req.method === 'PATCH') {
        await handleUpdateReminder(req, res, reminderId);
        return true;
      }
      await handleDeleteReminder(req, res, reminderId);
      return true;
    }
  }
  return false;
}

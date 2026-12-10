/**
 * Safe Firestore store for deterministic SMS quick-dismiss actions.
 * All writes use `safeUpdate`. Logs only ids, counts, and store names.
 *
 * @module services/outreach/sms-task-actions-store
 */

import type { Firestore } from '@google-cloud/firestore';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeUpdate } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  CHECKINS,
  phoneHash,
  sanitizeItemRefs,
  type CheckinItemRef,
  type CheckinRecord,
  type Env,
  type PendingQuickAction,
  type StoredCheckin,
  type TextKind,
} from './checkin-replies.js';

const log = createLogger({ module: 'sms-task-actions-store' });

export type QuickDismissAction = 'done' | 'drop' | 'snooze';

export interface QuickDismissStore {
  recentCheckins: (userId: string, fromPhone: string, env: Env) => Promise<StoredCheckin[]>;
  setPendingAction: (checkinId: string, pending: PendingQuickAction | null) => Promise<void>;
  applyAction: (
    userId: string,
    refs: readonly CheckinItemRef[],
    action: QuickDismissAction,
    now: Date,
    snoozeMs?: number
  ) => Promise<number>;
}

interface MutationCtx {
  readonly db: Firestore;
  readonly userId: string;
  readonly action: QuickDismissAction;
  readonly nowMs: number;
  readonly nowIso: string;
  readonly snoozeUntilMs: number;
  readonly snoozeUntilIso: string;
}

const VALID_KINDS: readonly TextKind[] = [
  'checkin',
  'follow-up',
  'reminder',
  'message',
  'on-behalf',
  'morning-brief',
  'call-result',
  'opt-in',
  'proactive',
  'coach-media',
];
const SUBCOLLECTIONS = {
  follow_ups: 'follow_through',
  commitments: 'commitments',
  reminders: 'reminders',
} as const;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function parsePendingAction(raw: unknown): PendingQuickAction | null {
  if (!isRecord(raw)) return null;
  const { action, promptedAt } = raw;
  if (
    (action !== 'done' && action !== 'drop' && action !== 'snooze') ||
    typeof promptedAt !== 'string'
  ) {
    return null;
  }
  const snoozeMs =
    typeof raw.snoozeMs === 'number' && Number.isFinite(raw.snoozeMs) ? raw.snoozeMs : undefined;
  return { action, promptedAt, ...(snoozeMs !== undefined ? { snoozeMs } : {}) };
}

const VALID_STORES: ReadonlyArray<CheckinItemRef['store']> = [
  'tasks',
  'follow_ups',
  'commitments',
  'reminders',
];

function parseItemRefs(raw: unknown): CheckinItemRef[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.flatMap((e: unknown): CheckinItemRef[] => {
    if (!isRecord(e) || typeof e.ref !== 'string') return [];
    const store = VALID_STORES.find((s) => s === e.store);
    return store ? [{ store, ref: e.ref }] : [];
  });
  return sanitizeItemRefs(out);
}

function docToCheckin(id: string, d: Record<string, unknown>): StoredCheckin | null {
  const userId = str(d.userId);
  const sentAt = str(d.sentAt);
  if (!userId || !sentAt) return null;
  const kind = VALID_KINDS.find((k) => k === d.kind);
  const itemRefs = parseItemRefs(d.itemRefs);
  const record: CheckinRecord = {
    userId,
    sessionId: str(d.sessionId) ?? '',
    sentAt,
    question: str(d.question) ?? '',
    status: d.status === 'failed' ? 'failed' : 'sent',
    phoneLast4: str(d.phoneLast4) ?? '',
    phoneHash: str(d.phoneHash) ?? '',
    ...(kind ? { kind } : {}),
    ...(str(d.refId) ? { refId: str(d.refId) } : {}),
    ...(str(d.personaId) ? { personaId: str(d.personaId) } : {}),
    ...(itemRefs ? { itemRefs } : {}),
    pendingQuickAction: parsePendingAction(d.pendingQuickAction),
  };
  return { id, ...record };
}

async function applyTaskMutations(ctx: MutationCtx, taskIds: ReadonlySet<string>): Promise<number> {
  const userRef = ctx.db.collection('bogle_users').doc(ctx.userId);
  const snap = await userRef.get();
  const prod =
    snap.exists && isRecord(snap.data()?.productivityData)
      ? (snap.data()?.productivityData as Record<string, unknown>)
      : null;
  if (!prod || !Array.isArray(prod.tasks)) return 0;

  let mutated = 0;
  const updated = prod.tasks.map((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !taskIds.has(entry.id)) return entry;
    mutated++;
    const patch =
      ctx.action === 'done'
        ? { status: 'completed', completedAt: ctx.nowIso }
        : ctx.action === 'drop'
          ? { status: 'cancelled', dismissedAt: ctx.nowIso }
          : { snoozedUntil: ctx.snoozeUntilIso };
    return { ...entry, ...patch, updatedAt: ctx.nowIso };
  });
  if (mutated > 0) await safeUpdate(userRef, { 'productivityData.tasks': updated });
  return mutated;
}

function docUpdateFields(
  store: keyof typeof SUBCOLLECTIONS,
  ctx: MutationCtx
): Record<string, unknown> {
  const { action, nowIso, nowMs, snoozeUntilIso, snoozeUntilMs } = ctx;
  if (store === 'follow_ups') {
    const patch =
      action === 'done'
        ? { status: 'done', closedAt: nowIso }
        : action === 'drop'
          ? { status: 'released', closedAt: nowIso }
          : { status: 'open', dueAt: snoozeUntilIso };
    return { ...patch, updatedAt: nowIso };
  }
  if (store === 'commitments') {
    const patch =
      action === 'done'
        ? { status: 'completed', completedAt: nowMs, closedAt: nowMs, closedVia: 'sms' }
        : action === 'drop'
          ? { status: 'cancelled', dismissedAt: nowMs, closedAt: nowMs, closedVia: 'sms' }
          : { followUpAfter: snoozeUntilMs, snoozedUntil: snoozeUntilIso };
    return { ...patch, updatedAt: nowMs };
  }
  const patch =
    action === 'done'
      ? { status: 'completed', completedAt: nowIso }
      : action === 'drop'
        ? { status: 'cancelled', dismissedAt: nowIso }
        : { scheduledFor: snoozeUntilIso, snoozedUntil: snoozeUntilIso };
  return { ...patch, updatedAt: nowIso };
}

export function firestoreQuickDismissStore(
  dbProvider: () => Firestore | null = getFirestoreDb
): QuickDismissStore {
  return {
    async recentCheckins(userId, fromPhone, env): Promise<StoredCheckin[]> {
      const db = dbProvider();
      if (!db) return [];
      const hash = phoneHash(fromPhone, env);
      const snap = hash
        ? await db.collection(CHECKINS).where('phoneHash', '==', hash).limit(20).get()
        : await db.collection(CHECKINS).where('userId', '==', userId).limit(20).get();
      return snap.docs
        .map((d) => docToCheckin(d.id, d.data()))
        .filter((r): r is StoredCheckin => r !== null && r.userId === userId);
    },

    async setPendingAction(checkinId, pending): Promise<void> {
      const db = dbProvider();
      if (!db) return;
      await safeUpdate(db.collection(CHECKINS).doc(checkinId), { pendingQuickAction: pending });
    },

    async applyAction(userId, refs, action, now, snoozeMs = 24 * 60 * 60 * 1000): Promise<number> {
      const db = dbProvider();
      if (!db || refs.length === 0) return 0;
      const nowMs = now.getTime();
      const snoozeUntilMs = nowMs + snoozeMs;
      const ctx: MutationCtx = {
        db,
        userId,
        action,
        nowMs,
        nowIso: now.toISOString(),
        snoozeUntilMs,
        snoozeUntilIso: new Date(snoozeUntilMs).toISOString(),
      };
      const taskIds = new Set(refs.filter((r) => r.store === 'tasks').map((r) => r.ref));
      const taskCount = taskIds.size > 0 ? await applyTaskMutations(ctx, taskIds) : 0;
      const userDoc = db.collection('bogle_users').doc(userId);
      const others = await Promise.all(
        refs
          .filter(
            (r): r is CheckinItemRef & { store: keyof typeof SUBCOLLECTIONS } => r.store !== 'tasks'
          )
          .map(async (item) => {
            try {
              const docRef = userDoc.collection(SUBCOLLECTIONS[item.store]).doc(item.ref);
              if (!(await docRef.get()).exists) return 0;
              await safeUpdate(docRef, docUpdateFields(item.store, ctx));
              return 1;
            } catch (error) {
              log.warn(
                { userId, store: item.store, error: String(error) },
                'Quick-dismiss write failed'
              );
              return 0;
            }
          })
      );
      return taskCount + others.reduce<number>((sum, n) => sum + n, 0);
    },
  };
}

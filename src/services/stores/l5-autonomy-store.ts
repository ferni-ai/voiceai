/**
 * L1 Firestore persistence adapter for L3-L5 autonomy state:
 * - Pre-meeting push dedupe across Cloud Run replicas (`bogle_users/{uid}/calendar_trigger_dedupe`,
 *   48h TTL; recursively erased on account deletion via `USER_RECORD_ROOTS` in `user-stores.ts`)
 * - Cross-domain meeting dossier inputs (`commitments` + `waiting_on`)
 *
 * @module services/stores/l5-autonomy-store
 */

import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';

export interface StoredMeetingDossierInputs {
  readonly openCommitments: readonly string[];
  readonly waitingOnItems: readonly string[];
}

export async function loadStoredMeetingDossierInputs(
  userId: string
): Promise<StoredMeetingDossierInputs> {
  const db = getFirestoreDb();
  if (!db || !userId) return { openCommitments: [], waitingOnItems: [] };
  const userRoot = db.collection('bogle_users').doc(userId);
  const [commitSnap, waitSnap] = await Promise.all([
    userRoot
      .collection('commitments')
      .where('status', '==', 'active')
      .limit(20)
      .get()
      .catch(() => null),
    userRoot
      .collection('waiting_on')
      .where('status', '==', 'awaiting')
      .limit(20)
      .get()
      .catch(() => null),
  ]);
  const openCommitments: string[] = [];
  if (commitSnap) {
    for (const d of commitSnap.docs) {
      const data = d.data();
      if (data.forgottenAt) continue;
      const desc = String(data.description ?? '').trim();
      if (desc) openCommitments.push(desc);
    }
  }
  const waitingOnItems: string[] = [];
  if (waitSnap) {
    for (const d of waitSnap.docs) {
      const data = d.data();
      if (data.forgottenAt) continue;
      const label =
        `${String(data.sentToName ?? data.sentTo ?? '')}: ${String(data.subject ?? '')}`.trim();
      if (label) waitingOnItems.push(label);
    }
  }
  return { openCommitments, waitingOnItems };
}

function parseExpiresAtMs(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: unknown }).toDate === 'function'
  ) {
    const d = (value as { toDate: () => Date }).toDate();
    return d instanceof Date && Number.isFinite(d.getTime()) ? d.getTime() : null;
  }
  return null;
}

export async function hasCalendarTriggerDedupe(
  userId: string,
  eventId: string,
  nowMs: number = Date.now()
): Promise<boolean> {
  const db = getFirestoreDb();
  if (!db || !userId || !eventId) return false;
  const key = eventId.replace(/[^\w.-]/g, '_').slice(0, 120);
  const doc = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('calendar_trigger_dedupe')
    .doc(key)
    .get()
    .catch(() => null);
  if (!doc?.exists) return false;
  const expiresMs = parseExpiresAtMs(doc.data()?.expiresAt);
  if (expiresMs !== null && expiresMs <= nowMs) return false;
  return true;
}

export async function recordCalendarTriggerDedupe(userId: string, eventId: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db || !userId || !eventId) return;
  const key = eventId.replace(/[^\w.-]/g, '_').slice(0, 120);
  await db
    .collection('bogle_users')
    .doc(userId)
    .collection('calendar_trigger_dedupe')
    .doc(key)
    .set(
      cleanForFirestore({
        eventId,
        sentAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
      })
    )
    .catch(() => undefined);
}

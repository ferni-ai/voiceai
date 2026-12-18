/**
 * Durable Firestore store for Twilio pending calls (`twilio_pending_calls/{callSid}`).
 *
 * Persists outbound call context with a 1-hour TTL so multi-instance TwiML and
 * AMD callbacks always find the call context. Validates doc IDs before all reads/writes.
 *
 * @module services/stores/twilio-pending-call-store
 */
import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { getDurableFirestore, isValidFirestoreDocId } from './durable-firestore.js';

const PENDING_CALLS_COLLECTION = 'twilio_pending_calls';
const PENDING_CALL_TTL_MS = 60 * 60 * 1000;

export interface PendingCallInfo {
  recipientName: string;
  personaId: string;
  purpose: string;
  humanAnsweredAudioUrl?: string;
  voicemailMessage?: string;
  resolve?: (twiml: string) => void;
}

interface StoredPendingCallDoc extends Omit<PendingCallInfo, 'resolve'> {
  callSid: string;
  createdAt: string;
  expiresAt: string;
  expiresAtMs: number;
}

const fallbackPendingCalls = new Map<string, PendingCallInfo & { expiresAtMs: number }>();

export async function savePendingCall(callSid: string, info: PendingCallInfo): Promise<void> {
  if (!isValidFirestoreDocId(callSid)) {
    throw new Error('Invalid Twilio callSid');
  }
  const now = Date.now();
  const expiresAtMs = now + PENDING_CALL_TTL_MS;
  const db = getDurableFirestore();
  if (!db) {
    fallbackPendingCalls.set(callSid, { ...info, expiresAtMs });
    return;
  }
  const { resolve: _resolve, ...serializable } = info;
  const doc: StoredPendingCallDoc = {
    callSid,
    ...serializable,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
  };
  await db.collection(PENDING_CALLS_COLLECTION).doc(callSid).set(cleanForFirestore(doc));
}

export async function loadPendingCall(callSid: string): Promise<PendingCallInfo | null> {
  if (!isValidFirestoreDocId(callSid)) return null;
  const now = Date.now();
  const db = getDurableFirestore();
  if (!db) {
    const local = fallbackPendingCalls.get(callSid);
    if (!local) return null;
    if (local.expiresAtMs < now) {
      fallbackPendingCalls.delete(callSid);
      return null;
    }
    return local;
  }

  const ref = db.collection(PENDING_CALLS_COLLECTION).doc(callSid);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const data = snap.data() as Partial<StoredPendingCallDoc> | undefined;
  if (!data?.recipientName || !data.personaId || !data.purpose) return null;

  const expiresAtMs =
    typeof data.expiresAtMs === 'number'
      ? data.expiresAtMs
      : data.expiresAt
        ? Date.parse(data.expiresAt)
        : 0;
  if (expiresAtMs > 0 && expiresAtMs < now) {
    await ref.delete().catch(() => undefined);
    return null;
  }
  return {
    recipientName: data.recipientName,
    personaId: data.personaId,
    purpose: data.purpose,
    humanAnsweredAudioUrl: data.humanAnsweredAudioUrl,
    voicemailMessage: data.voicemailMessage,
  };
}

export async function deletePendingCall(callSid: string): Promise<void> {
  if (!isValidFirestoreDocId(callSid)) return;
  fallbackPendingCalls.delete(callSid);
  const db = getDurableFirestore();
  if (!db) return;
  await db
    .collection(PENDING_CALLS_COLLECTION)
    .doc(callSid)
    .delete()
    .catch(() => undefined);
}

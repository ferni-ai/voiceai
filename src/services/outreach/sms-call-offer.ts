/**
 * "Want me to call you now?", asked by text, and the YES that answers it.
 *
 * The open question is `callOfferedAtMs` on the member's text-reply record
 * (sms_rate_limits/{uid}, sms-reply-store.ts: a time, never words), so any
 * server instance can read the answer. It lasts ten minutes, and their next text
 * closes it whatever it says, so an "ok" later in the chat rings nobody. Both
 * calls throw when the record can't be read: no call is placed on a question we
 * can't show was asked.
 *
 * @module services/outreach/sms-call-offer
 */
import { getFirestoreDb } from '../../utils/firestore-utils.js';

export const CALL_OFFER = 'Want me to call you now? Text back YES and your phone will ring.';

const OPEN_MS = 10 * 60_000;
/** The record is shared: three hours, as its AI reminder needs, so an offer never shortens it. */
const KEEP_MS = 3 * 3_600_000;

/** The whole text is a yes. No emoji but a thumbs up: "sure 🙄" is not one. */
const YES =
  /^(?:yes|yeah|yep|yup|ya|sure|ok|okay|please|go ahead|do it|(?:please )?call me)(?:[ ,]+(?:yes|please|sure|now|go ahead|do it|call me))*[\s.!👍]*$/iu;

export const isYesToCall = (text: string): boolean => YES.test(text.trim());

function recordOf(userId: string): FirebaseFirestore.DocumentReference {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore not available');
  return db.collection('sms_rate_limits').doc(userId);
}

export async function openCallOffer(userId: string, nowMs = Date.now()): Promise<void> {
  const expireAt = new Date(nowMs + KEEP_MS);
  await recordOf(userId).set({ userId, callOfferedAtMs: nowMs, expireAt }, { merge: true });
}

/** Closes the open offer. True once, so Twilio sending the same YES twice rings once. */
export async function takeCallOffer(userId: string, nowMs = Date.now()): Promise<boolean> {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore not available');
  const ref = recordOf(userId);
  return db.runTransaction(async (tx) => {
    const offeredAt: unknown = (await tx.get(ref)).data()?.callOfferedAtMs;
    if (typeof offeredAt !== 'number') return false;
    tx.set(ref, { callOfferedAtMs: null }, { merge: true });
    return nowMs - offeredAt < OPEN_MS;
  });
}

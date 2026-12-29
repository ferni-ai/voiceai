/**
 * Which messages of the reply mailbox were already handled:
 * email_replies_handled/{gmail message id}. The mailbox is read-only to us, so
 * nothing can be marked there. Holds no person, address or words.
 *
 * A message is claimed before it is handled. If the server is cut off halfway,
 * the claim lapses and a later run takes it again, three times at most.
 *
 * @module services/outreach/email-reply/handled-messages
 */
import { getFirestoreDb } from '../../../utils/firestore-utils.js';
import { safeUpdate } from '../../../utils/safe-firestore.js';

const HANDLED = 'email_replies_handled';
const LEASE_MS = 10 * 60_000;
const MAX_TRIES = 3;
/** Longer than the two days the mailbox is read back (reply-mailbox.ts). */
const KEEP_MS = 7 * 24 * 3600_000;

function handled(): FirebaseFirestore.CollectionReference {
  const db = getFirestoreDb();
  if (!db) throw new Error('Firestore not available');
  return db.collection(HANDLED);
}

/** True when this run may handle the message now. */
export async function claimMessage(id: string, now: Date): Promise<boolean> {
  const ref = handled().doc(id);
  return ref.firestore.runTransaction(async (tx) => {
    const before = (await tx.get(ref)).data();
    const tries = (before?.tries as number | undefined) ?? 0;
    const leased = before !== undefined && now.getTime() < Date.parse(before.at) + LEASE_MS;
    if (before?.done === true || leased || tries >= MAX_TRIES) return false;
    tx.set(ref, {
      done: false,
      at: now.toISOString(),
      tries: tries + 1,
      expireAt: new Date(now.getTime() + KEEP_MS),
    });
    return true;
  });
}

export async function finishMessage(id: string): Promise<void> {
  await safeUpdate(handled().doc(id), { done: true });
}

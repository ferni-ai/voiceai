/**
 * Safety mode for a call that keeps nothing (EPHEMERAL_CALL; Seth, 2026-12-29: "Switch to
 * safety mode").
 *
 * A call that keeps nothing runs under a throwaway `ephemeral:` subject that is erased when
 * it ends. If a crisis came up on it, the crisis records the call wrote (ids, enums and
 * times, never words) move to the caller's own account before the erase, so the follow-up
 * on their next call, the proactive quiet window and the safety record work as for any
 * call. Everything else the call wrote is still erased.
 *
 * Two stores hold them: `crisis_events` (top level, keyed by its `userId` field; the
 * record is re-pointed) and `bogle_users/{uid}/crisis_signals` (copied under the owner's
 * record with the same document ids, so a second pass writes nothing new). Logs counts only.
 *
 * @module services/platform/ephemeral-safety-records
 */

import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { USER_RECORDS_COLLECTION } from './user-stores.js';

type Db = FirebaseFirestore.Firestore;

const CRISIS_EVENTS = 'crisis_events';
const CRISIS_SIGNALS = 'crisis_signals';

/** The record with every top-level field naming the throwaway subject now naming the owner */
function reowned(
  data: FirebaseFirestore.DocumentData,
  subject: string,
  owner: string
): FirebaseFirestore.DocumentData {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, value === subject ? owner : value])
  );
}

/**
 * Move the call's crisis records from the throwaway subject to the owner's account.
 * Returns how many records moved. The caller makes sure `subject` is a throwaway id and
 * `owner` a real account.
 */
export async function moveCrisisRecordsToOwner(
  db: Db,
  subject: string,
  owner: string
): Promise<number> {
  const events = await db.collection(CRISIS_EVENTS).where('userId', '==', subject).get();
  const signals = await db
    .collection(USER_RECORDS_COLLECTION)
    .doc(subject)
    .collection(CRISIS_SIGNALS)
    .get();
  if (events.empty && signals.empty) return 0;
  const ownerSignals = db.collection(USER_RECORDS_COLLECTION).doc(owner).collection(CRISIS_SIGNALS);
  const batch = db.batch();
  for (const doc of events.docs) batch.update(doc.ref, cleanForFirestore({ userId: owner }));
  for (const doc of signals.docs) {
    batch.set(ownerSignals.doc(doc.id), cleanForFirestore(reowned(doc.data(), subject, owner)));
  }
  await batch.commit();
  return events.size + signals.size;
}

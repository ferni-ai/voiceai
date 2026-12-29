/**
 * Leftover calls that keep nothing (EPHEMERAL_CALL). Each such call runs under a throwaway
 * `ephemeral:` subject that is erased when it ends. If the erase never ran (the worker
 * died) or stopped (the safety move failed, so nothing was erased on purpose), the
 * subject's records stay, which breaks the promise made to the caller. These two helpers
 * let a later call find and finish them.
 *
 * The mark lives on the subject's own record, bogle_users/{subject}: the account erase
 * deletes that record last, so a finished erase removes the mark with everything else, and
 * an unfinished one leaves it. It holds the owner (for safety mode) and the start time,
 * never words.
 *
 * @module services/platform/ephemeral-leftovers
 */

import { cleanForFirestore } from '../../utils/firestore-utils.js';
import { USER_RECORDS_COLLECTION } from './user-stores.js';

type Db = FirebaseFirestore.Firestore;

const PREFIX = 'ephemeral:';
/** The id just after every `ephemeral:` id (';' follows ':'), the end of the range */
const PREFIX_END = 'ephemeral;';
/** How many subject records one look reads */
const PAGE = 50;

export interface EphemeralLeftover {
  subject: string;
  owner: string | null;
}

/** Mark a throwaway subject as a call in progress, with its owner for safety mode */
export async function markEphemeralCall(
  db: Db,
  subject: string,
  owner: string | null,
  now: Date
): Promise<void> {
  if (!subject.startsWith(PREFIX)) throw new Error('Not a throwaway ephemeral subject');
  await db
    .collection(USER_RECORDS_COLLECTION)
    .doc(subject)
    .set(cleanForFirestore({ ephemeralOwner: owner, ephemeralStartedAt: now.toISOString() }), {
      merge: true,
    });
}

/**
 * Throwaway subjects whose call started more than `olderThanMs` ago and whose records were
 * never erased. A subject with no mark is left alone: without its owner, a crisis record
 * of the call could not be moved to safety first.
 */
export async function staleEphemeralCalls(
  db: Db,
  olderThanMs: number,
  now: Date
): Promise<{ stale: EphemeralLeftover[]; unmarked: number }> {
  const snap = await db
    .collection(USER_RECORDS_COLLECTION)
    .orderBy('__name__')
    .startAt(PREFIX)
    .endBefore(PREFIX_END)
    .limit(PAGE)
    .get();
  const cutoff = now.getTime() - olderThanMs;
  const stale: EphemeralLeftover[] = [];
  let unmarked = 0;
  for (const doc of snap.docs) {
    const started: unknown = doc.get('ephemeralStartedAt');
    const at = typeof started === 'string' ? Date.parse(started) : Number.NaN;
    if (Number.isNaN(at)) {
      unmarked += 1;
      continue;
    }
    if (at > cutoff) continue; // a call that may still be running
    const owner: unknown = doc.get('ephemeralOwner');
    stale.push({ subject: doc.id, owner: typeof owner === 'string' && owner ? owner : null });
  }
  return { stale, unmarked };
}

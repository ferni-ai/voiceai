/**
 * The quiet window after a crisis for one account (CRISIS_QUIET_DAYS, hadCrisisWithin), as one
 * read the dialers share. A pure read with no flag: the callers outside safety decide when it
 * applies (outreach/owner-call-quiet.ts, voip-ring-push.ts). No database reads as quiet.
 *
 * @module services/safety/crisis-quiet-now
 */
import { CRISIS_QUIET_DAYS, hadCrisisWithin } from '../human-transfer/crisis-signals.js';

/** Inside the quiet window (hadCrisisWithin), or unreadable. */
export async function crisisQuietNow(
  db: Pick<FirebaseFirestore.Firestore, 'collection'> | null,
  userId: string,
  now: Date = new Date()
): Promise<boolean> {
  if (!db) return true;
  return hadCrisisWithin(db, userId, CRISIS_QUIET_DAYS, now);
}

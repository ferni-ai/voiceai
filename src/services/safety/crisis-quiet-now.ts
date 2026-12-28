/**
 * The quiet window after a crisis for one account (CRISIS_QUIET_DAYS, readRecentCrisis), as one
 * read the dialers share. A pure read with no flag: the callers outside safety decide when it
 * applies (outreach/owner-call-quiet.ts, voip-ring-push.ts). No database reads as quiet.
 *
 * @module services/safety/crisis-quiet-now
 */
import { holdsContentBack, readRecentCrisis } from './recent-crisis.js';

/** Inside the quiet window (readRecentCrisis for content), or unreadable. */
export async function crisisQuietNow(
  db: Pick<FirebaseFirestore.Firestore, 'collection'> | null,
  userId: string,
  now: Date = new Date()
): Promise<boolean> {
  if (!db) return true;
  return holdsContentBack(await readRecentCrisis(db, userId, { mode: 'holdsContent', now }));
}

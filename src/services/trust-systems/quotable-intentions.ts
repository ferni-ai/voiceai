/**
 * The stated plans ("I'm going to call my sister this week") that the call-start greeting and a
 * teammate's handoff note may say back to the caller. None after a crisis: on a held call
 * (memoryHeld: a crisis read on it, MINOR_CARE, a try-first visitor), or within CRISIS_QUIET_DAYS of
 * a crisis-level signal (readRecentCrisis, the shared rule the pondered opener and the greeting date
 * use). No database, or a read that fails, counts as a crisis: the list comes back empty.
 *
 * The records export reads getPendingIntentions directly and keeps every entry.
 *
 * @module trust-systems/quotable-intentions
 */
import { memoryHeld } from '../../utils/minor-care.js';
import { holdsContentBack, readRecentCrisis } from '../safety/index.js';
import { getPendingIntentions, type PendingIntention } from './small-wins.js';
import { getTrustDb } from './trust-doc.js';

/** The caller's pending intentions, or none on a held call or inside the crisis quiet days. */
export async function quotableIntentions(
  userId: string,
  sessionId: string | undefined
): Promise<PendingIntention[]> {
  const pending = getPendingIntentions(userId);
  if (pending.length === 0 || memoryHeld(sessionId)) return [];
  let db: FirebaseFirestore.Firestore;
  try {
    db = getTrustDb();
  } catch {
    return [];
  }
  if (holdsContentBack(await readRecentCrisis(db, userId, { mode: 'holdsContent' }))) return [];
  return pending;
}

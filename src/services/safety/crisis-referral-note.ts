/**
 * The call's referral note: when the reply gate decided a crisis reply, and
 * (later, from playout) whether the 988 line was heard. One note per call, so
 * every reader of "was this caller referred, and when" asks one place.
 *
 * Per call (the session id the reply gate and the turn pipeline share), in
 * memory, for 6 hours from the last thing noted, like the call's risk
 * (crisis-call-risk.ts). CRISIS_FRESH_WINDOW (crisis-read-state.ts) reads
 * `decidedTurn` into the classifier's state, and only with it on does the reply
 * gate note anything here (noteReferralForState): no crisis record that nothing
 * reads.
 *
 * @module CrisisReferralNote
 */

/** What is known about this call's crisis referral. */
export interface ReferralNote {
  /** The call's turn count when the reply gate last decided a crisis reply. */
  decidedTurn?: number;
}

const TTL_MS = 6 * 60 * 60 * 1000;
/** Calls kept at most; the least recently noted goes first. */
const MAX_CALLS = 512;

const notes = new Map<string, { at: number; note: ReferralNote }>();

/** The reply gate decided a crisis reply on this turn of the call. */
export function noteReferralDecided(sessionId: string, turn: number, now = Date.now()): void {
  for (const [id, kept] of notes) if (now - kept.at > TTL_MS) notes.delete(id);
  const note = { ...notes.get(sessionId)?.note, decidedTurn: turn };
  notes.delete(sessionId);
  if (notes.size >= MAX_CALLS) {
    const oldest = notes.keys().next().value;
    if (oldest !== undefined) notes.delete(oldest);
  }
  notes.set(sessionId, { at: now, note });
}

/** This call's note; empty when nothing was noted, or it is older than 6 hours. */
export function referralNoteOf(sessionId: string, now = Date.now()): Readonly<ReferralNote> {
  const kept = notes.get(sessionId);
  return kept && now - kept.at <= TTL_MS ? kept.note : {};
}

/** With the call's risk (resetCrisisCallRisk), and for tests. */
export function resetCrisisReferralNotes(): void {
  notes.clear();
}

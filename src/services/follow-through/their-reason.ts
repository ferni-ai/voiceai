/**
 * The opener's thread for a follow-up that carries the caller's own reason (FOLLOW_THROUGH_REASONS,
 * frontier move 35). Motivational interviewing works through the person's own reasons, so when a
 * plan has stalled Ferni hands theirs back, in their words, once; when it went fine he says nothing
 * of it. Pure: the caller decides whether the flag is on and whether the reason is still allowed.
 *
 * @module services/follow-through/their-reason
 */

/** The thread line: the follow-up, then their reason and how to use it. */
export function withTheirReason(text: string, why: string): string {
  return `${text} (their own reason for it, in their words: "${why}". If it stalled, give that reason back to them in one sentence, as theirs, never as a lecture. If it went fine, leave it unsaid.)`;
}

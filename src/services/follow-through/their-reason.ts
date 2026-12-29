/**
 * The caller's own reason for a plan, as a note to Ferni (FOLLOW_THROUGH_REASONS, frontier move
 * 35). Motivational interviewing works through the person's own reasons, so when a plan has
 * stalled Ferni hands theirs back, in their words, once; when it went fine, or they sound low, he
 * says nothing of it. `withoutTheirReasons` takes every such note back out of a text, for a call
 * where the reasons are held (a crisis signal or hard news). Pure: the caller decides whether the
 * flag is on and whether the reason is still allowed.
 *
 * @module services/follow-through/their-reason
 */

const OPEN = ' (their own reason for it, in their words: "';
const CLOSE =
  '". If it stalled, and only if they sound up for it, give that reason back to them in one sentence, as theirs, never as a lecture. If they sound low or it went fine, leave it unsaid.)';

/** The line, then their reason and how to use it. */
export function withTheirReason(text: string, why: string): string {
  return `${text}${OPEN}${why}${CLOSE}`;
}

/** The text with every reason note taken out: what it was before withTheirReason. */
export function withoutTheirReasons(text: string): string {
  let out = text;
  for (let i = out.indexOf(OPEN); i !== -1; i = out.indexOf(OPEN, i)) {
    const end = out.indexOf(CLOSE, i + OPEN.length);
    if (end === -1) break;
    out = out.slice(0, i) + out.slice(end + CLOSE.length);
  }
  return out;
}

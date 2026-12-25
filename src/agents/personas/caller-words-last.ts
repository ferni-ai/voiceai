/**
 * CALLER_WORDS_LAST=on: the per-turn reminder ends by restating what the caller just said, so
 * their words, not a note about how to talk, are the last thing the model reads before it replies.
 *
 * Measured on dev (TURN_RECEIPTs, 2026-12-20/21, about 800 turns): the caller's latest words are
 * about 10 tokens at the median, and the reminder that follows them (turn-style.ts) is about 1.4k
 * tokens on the main lane. On every turn the notes outweigh the words, about 39 times at the median.
 * The nightly's widest gaps against real people are understanding and thought (#6063).
 *
 * The reminder keeps its place and its form ("\n\n(...)"): the request measure, the fast lane and
 * the unverified-speaker check all read it there. Only its end changes. A crisis turn is never
 * changed: buildTurnReminder (turn-request.ts) skips this on a crisis-guided turn (shape: false),
 * while an escalation is pending (held), and on every later turn of a call with crisis risk noted
 * (exits-held.ts). An unverified speaker's reminder is never changed either.
 *
 * @module agents/personas/caller-words-last
 */

import { flagOn, type Env } from '../../config/env-flag.js';

/** Longer turns keep their last words: the end of what they said is what the reply answers. */
const MAX_WORDS_CHARS = 400;

function callerWordsLastOn(env: Env = process.env): boolean {
  return flagOn('CALLER_WORDS_LAST', env);
}

/**
 * Their words, on one line, at most MAX_WORDS_CHARS, cut at a word from the front. Their double
 * quotes become single ones, so the quote around their words ends where their words end, and their
 * parentheses become commas, so they can't close the reminder's own parenthesis early.
 */
function lastWordsOf(words: string): string {
  const flat = words
    .replace(/\s+/g, ' ')
    .replace(/["\u201c\u201d\u201e\u00ab\u00bb\uff02]/g, "'")
    .replace(/[()]/g, ',')
    .trim();
  if (flat.length <= MAX_WORDS_CHARS) return flat;
  const tail = flat.slice(flat.length - MAX_WORDS_CHARS);
  const start = tail.indexOf(' ');
  return start < 0 ? tail : tail.slice(start + 1);
}

/**
 * The reminder, ending on the caller's words. Unchanged when the flag is off, on a `careful` turn
 * (crisis guidance or a pending escalation), when there is no reminder (nothing buries the words),
 * or when there are no words (a tool round or a silence).
 */
export function withCallerWordsLast(
  reminder: string,
  words: string,
  careful = false,
  env: Env = process.env
): string {
  if (careful || !reminder || !callerWordsLastOn(env)) return reminder;
  const said = lastWordsOf(words);
  if (!said) return reminder;
  return (
    `${reminder} Those notes only shape how you say it. What you answer is what they just said, ` +
    `in their own words: "${said}". Reply to what they meant, without repeating it back.`
  );
}

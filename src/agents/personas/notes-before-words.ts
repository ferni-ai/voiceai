/**
 * DIRECTOR_NOTES_BEFORE_WORDS (off by default, #1416): say that the director's notes come from
 * before the caller's latest words.
 *
 * The director writes its notes as soon as Ferni finishes a reply, before the caller speaks
 * again (director-notes.ts), and the next request carries them after the caller's new words. When
 * the caller then moves on, a note about the old topic pulls Ferni back to it. Dev nightly
 * 2026-12-07, follow-through call: the note said the caller was anxious about the email he had
 * sent; he then said "The running, not so much. Once, maybe.", and Ferni answered "Right into the
 * void." about the email. Both judge samples scored understanding 1 on that line.
 *
 * On: the notes are labelled as written before the caller's latest words, and the caller wins
 * when they have moved on. Off: the notes read exactly as before.
 *
 * @module agents/personas/notes-before-words
 */

import { flagOn } from '../../config/env-flag.js';
import { formatNotes as plainNotes } from './director-notes.js';

type Env = Record<string, string | undefined>;

function notesBeforeWordsOn(env: Env = process.env): boolean {
  return flagOn('DIRECTOR_NOTES_BEFORE_WORDS', env);
}

const LABEL = '[Director: ';
const BEFORE_WORDS =
  '[Director, written before their latest words; if they have moved on, follow them, not this: ';

/** The notes as the text appended to the caller's latest words for this request. */
export function formatNotes(notes: string[], env: Env = process.env): string {
  const plain = plainNotes(notes);
  if (!plain.startsWith(LABEL) || !notesBeforeWordsOn(env)) return plain;
  return BEFORE_WORDS + plain.slice(LABEL.length);
}

/**
 * Did the caller only say hello back to the question Ferni just asked?
 *
 * #4535: Ferni's opener asks "How's your afternoon going?", the caller says only
 * "Hey Ferni.", and Ferni answers his own question ("Not too bad over here...",
 * then the same question again), about one call in five in the handoff-by-name
 * eval. Read by its words, a bare hello is something shared (callerMove's
 * fall-through), and on a share turn the shape can ask for "a small piece" of his
 * own life (SECOND_STORY, turn-shape.ts): on this turn, his answer to his own
 * question. A model read of the hello as about him gets "they asked about you".
 *
 * GREETED_BACK_NOTE (kill switch, on): on such a turn the shape says they only
 * said hello, with no story of his own and no "they asked about you"
 * (turn-shape.ts). A hello is the strict one from caller-greeting.ts: greeting
 * words, a persona's name, saying who it is. Anything else, "how are you", "and
 * you?", "pretty good", is not one, so a real ask about him is still answered,
 * and a real answer is still taken up.
 *
 * @module agents/personas/greeted-back
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { endsOnQuestion, lastFerniLine } from './answer-turn.js';
import { onlyGreets } from './caller-greeting.js';

/** The shape's line on such a turn (turn-shape.ts): they only said hello back to his question. */
export const GREETED_BACK =
  "They only said hello back: they haven't asked about you or answered your question yet. Don't answer it yourself or say how you are; say hi back in a few words and let your question stand, or ask it again lightly.";

/**
 * "Good" or "fine" on its own answers "how's it going?"; caller-greeting.ts counts
 * "good" as a greeting word for "good morning".
 */
const ANSWERS_HOW = /\b(?:good|fine)\b(?!\s+(?:morning|afternoon|evening|night)\b)/i;

function greetedBackNoteEnabled(env: Env = process.env): boolean {
  return flagOn('GREETED_BACK_NOTE', env);
}

/** Ferni's last line asked something, and the caller's words (`said`) only greet him back. */
export function greetsBack(
  items: Parameters<typeof lastFerniLine>[0],
  said: string,
  env: Env = process.env
): boolean {
  if (!greetedBackNoteEnabled(env) || !said.trim()) return false;
  const question = lastFerniLine(items);
  return endsOnQuestion(question) && onlyGreets(said, question) && !ANSWERS_HOW.test(said);
}

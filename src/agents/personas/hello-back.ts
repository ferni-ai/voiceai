/**
 * A hello is not an answer: Ferni's question stays open.
 *
 * Dev nightlies 2026-12-10 (#4965): Ferni opened a return call with "How's your
 * day going so far?", the caller said only "Hey Ferni, it's me again.", and he
 * went on "Pretty good, just winding down", answering his own question as if he
 * were them. In every logged call the hello was shaped by the regex fallback as
 * something shared (move share, with candor, a curious question or an advice
 * ask on top) while the model's read, still in flight, said ack. Nothing in the
 * request said the question was still theirs.
 *
 * HELLO_BACK_HOLD=on: when the caller's words are only a hello or who it is
 * (caller-greeting.ts onlyGreets) after a Ferni line that ended on a question,
 * the turn is shaped as an acknowledgement and one line says the question is
 * still open. "Good, thanks!" or "Not much, just got home" answer it, so they
 * are left alone. Off, nothing changes.
 *
 * @module agents/personas/hello-back
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { endsOnQuestion, lastFerniLine } from './answer-turn.js';
import { onlyGreets } from './caller-greeting.js';
import type { TurnSignals } from './turn-extras.js';

export function helloBackHoldOn(env: Env = process.env): boolean {
  return flagOn('HELLO_BACK_HOLD', env);
}

/** No example reply: the model repeats examples word for word. */
export const HELLO_BACK_LINE =
  'They have only said hello, so your question is still open and theirs to answer. Greet them back in a few words and leave the question with them, or ask it again lightly. Never answer it yourself, and never speak as if you were them.';

interface Item {
  type?: string;
  role?: string;
  textContent?: string;
}

/** The caller's words are only a hello after a Ferni line that asked them something. */
export function helloAfterQuestion(items: ReadonlyArray<Item>, said: string): boolean {
  const asked = lastFerniLine(items);
  return endsOnQuestion(asked) && onlyGreets(said, asked);
}

/** The hello's signals: an acknowledgement, with no advice ask or story of his own. */
export function asHello(signals: TurnSignals): TurnSignals {
  return { ...signals, move: 'ack', adviceFits: false, ownStory: false };
}

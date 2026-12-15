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
 * the turn is shaped as an acknowledgement and its whole style reminder is one
 * line saying the question is still open. With the shape's lines kept beside it
 * (a question allowance, stances), 1 dev call in 9 still answered "It's going
 * well" (2026-12-11), so a hello gets nothing else. "Good, thanks!" or "Not much, just got home" answer it, so they
 * are left alone. Off, nothing changes.
 *
 * @module agents/personas/hello-back
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { endsOnQuestion, lastFerniLine } from './answer-turn.js';
import { onlyGreets } from './caller-greeting.js';
import { regexSignals, type TurnSignals } from './turn-extras.js';
import { callerMove } from './turn-shape.js';

function helloBackHoldOn(env: Env = process.env): boolean {
  return flagOn('HELLO_BACK_HOLD', env);
}

/** No example reply: the model repeats examples word for word. */
export const HELLO_BACK_LINE =
  'THIS REPLY: they have only said hello, so the question you just asked them is still open, and nobody has asked you anything. Greet them back in a few words, then leave your question with them or ask it again lightly. Never answer it yourself, never say how your own day is going, and never speak as if you were them.';

interface Item {
  type?: string;
  role?: string;
  textContent?: string;
}

/** The caller's words are only a hello after a Ferni line that asked them something. */
export function helloAfterQuestion(items: readonly Item[], said: string): boolean {
  const asked = lastFerniLine(items);
  return endsOnQuestion(asked) && onlyGreets(said, asked);
}

/** The reminder text and the extras logged with it. */
interface Reminder {
  text: string;
  extras: string[];
}

/** What HELLO_BACK_HOLD does to one turn. On any other turn, or off, it changes nothing. */
interface HelloBack {
  signals: TurnSignals | undefined;
  /** The shape's reminder, given the signals the turn was shaped with. */
  finish: (shape: Reminder, shaped: TurnSignals | undefined) => Reminder;
}

/**
 * A hello after his question: its signals are an acknowledgement, with no advice ask or story of
 * his own, and the reminder is only the hold, since the shape's question allowance and stance
 * lines invited talk (dev 2026-12-11: 1 in 9 still answered "It's going well" with them on). On a
 * call with crisis risk, hard news or a trouble the shape's care lines stay, with the hold after.
 */
export function helloBackFor(
  items: readonly Item[],
  said: string,
  signals: TurnSignals | undefined
): HelloBack {
  if (!helloBackHoldOn() || !helloAfterQuestion(items, said)) return { signals, finish: (r) => r };
  const base = signals ?? regexSignals(said, callerMove(said));
  return {
    signals: { ...base, move: 'ack', adviceFits: false, ownStory: false },
    finish: (shape, shaped) =>
      shaped?.crisisRisk || shaped?.heavy || shaped?.trouble
        ? {
            text: [shape.text, HELLO_BACK_LINE].filter(Boolean).join(' '),
            extras: [...shape.extras, 'hello_back'],
          }
        : { text: HELLO_BACK_LINE, extras: ['hello_back'] },
  };
}

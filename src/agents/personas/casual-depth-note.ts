/**
 * What a casual turn is asked for with `CASUAL_DEPTH=on` (off by default, #6321).
 *
 * The compact reminder drops the style note, so a casual reply was asked only to be
 * short and friendly: it agreed, summed up or wished them well. This asks for one
 * real thing back.
 *
 * Judged blind on casual moments of the 2026-12-26 nightly, two replies each:
 * - the main model over the small one, same prompt (137 moments): sounds like a friend
 *   68% [62, 73], engaging 65% [59, 71], thoughtful 66% [59, 72]; worse misread 15 to 87.
 * - this note over no note, both on the main model (the 122 it applies to): 58% [51, 64],
 *   64% [57, 70], 63% [56, 70]; misreads 19 to 19, question endings 33% against 28%.
 * On the small model the note loses, so the one flag also sends casual turns to the
 * main model (model-provider/fast-lane.ts).
 *
 * A goodbye, a bare "ok" and a yes (often to an offer of his) get no note: there is
 * nothing in them to pick up, and a goodbye should end.
 *
 * @module agents/personas/casual-depth-note
 */
import { plainYes } from '../../utils/teammate-talk.js';
import { leavingNow } from '../shared/call-farewell.js';
import { callerMove } from './caller-move.js';

const CASUAL_DEPTH_NOTE = [
  'Build only on what they actually told you: never fill in details of their day, plans or people they did not mention.',
  'Talk like a close friend, not a therapist, coach or host.',
  'Take the one thing in what they just said that is most interesting, odd or telling, and do something with it: your own opinion, a small tease, a picture it puts in your head, or what it says about them.',
  "Don't just agree, praise, sum it up or wish them well.",
  'If they are low, hurt, scared or tired, no jokes: say one true, plain thing about their situation, and stay with them.',
  "Give them something they'll want to answer without having to ask; ask only if you are worried about them or really curious, and then about something specific.",
].join(' ');

/**
 * Goodbyes leavingNow misses. Closing the sentence matters: "I'm heading out to dinner with
 * my wife" and "I said goodbye to my old job today" are news, and get the note.
 */
const OFF_NOW =
  /\b(?:i'?m (?:heading out|(?:going |off )to (?:bed|sleep))|(?:have to|need to|gotta|should) go to (?:bed|sleep)|(?:gonna|going to|gotta|should) hop off)(?=\s*(?:$|[.,!?;:]|(?:now|soon)\b))|^\W*(?:\w+\W+){0,2}time for bed\b/i;

/** The note for these caller words, or null when they leave nothing to pick up. */
export function casualDepthNote(words: string): string | null {
  const bare =
    leavingNow(words) || OFF_NOW.test(words) || plainYes(words) || callerMove(words) === 'ack';
  return bare ? null : CASUAL_DEPTH_NOTE;
}

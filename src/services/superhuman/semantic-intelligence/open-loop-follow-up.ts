/**
 * What Ferni says back about an open loop, in words a person would use.
 *
 * Before: "You mentioned you were going to i need to um. How did that go?".
 * The detector keeps its whole match as `content` ("i need to um"), lead
 * words, fillers and all, and the old template put it after "you were going to" as said.
 *
 * Here the lead ("I'll", "I need to", "I'm worried about") and the fillers are taken off,
 * the caller's "my" and "I" become "your" and "you", and a loop with nothing left that
 * says what they meant to do gets no line at all. With OPEN_LOOP_CLEAN_TEXT on, the
 * detector also skips such a loop, so it is never stored.
 *
 * Pure: no I/O.
 *
 * @module services/superhuman/semantic-intelligence/open-loop-follow-up
 */

import { flagOn, type Env } from '../../../config/env-flag.js';

/** Whether loops are worded (and junk ones skipped) by this module. */
export function openLoopCleanTextOn(env: Env = process.env): boolean {
  return flagOn('OPEN_LOOP_CLEAN_TEXT', env);
}

/** The loop fields a follow-up line is made from. */
export interface LoopForText {
  type: string;
  content: string;
  relatedTopic?: string;
  emotionAtCreation?: string;
}

/** What the detector's patterns start with: taken off so only the plan is left. */
const LEAD =
  /^(?:(?:tomorrow|tonight|today|this week(?:end)?|next week)\s+)?i(?:['’]m| am)?\s*(?:going to|gonna|planning to|plan to|worried(?: about)?|concerned(?: about)?|scared(?: of| about)?|anxious(?: about)?)\s+|^(?:(?:tomorrow|tonight|today|this week(?:end)?|next week)\s+)?i(?:['’]ll| will| need to| have to| should| promised(?: to)?| committed to)\s+/i;

/** Speech that carries nothing: hesitations and hedges. Whole words only. */
const FILLER = new Set(
  'uh uhh um umm er erm ah hm hmm mm mhm like basically actually literally kinda sorta yeah yep okay ok just'.split(
    ' '
  )
);
const FILLER_PHRASE = /\b(?:you know|i mean|sort of|kind of)\b/gi;

/**
 * Words a plan trails off on: taken off the end ("drive to the bakery for"). Not "by": it is
 * often part of the verb ("stop by").
 */
const DANGLING = new Set(
  'to and or but with of for from about at in on so then if because i really'.split(' ')
);
/** Words a cut-off plan ends on: it stopped before saying what ("bake my aunt some"). */
const UNFINISHED = new Set(
  'the a an that this my your his her their our some something one there'.split(' ')
);
/** Words that don't join ("watch the or shows"): speech-to-text lost a word. */
const GARBLED = /\b(?:to|the|a|an|of) (?:or|and|but)\b/i;
/** A plan about "it" or "that" has no referent days later ("think about it", "finish that"). */
const NO_REFERENT = /\b(?:it|that|this)\b|^afford\b/i;

/** Words that say nothing about what the plan is. */
const EMPTY = new Set(
  'i you it that this be do go get have just really maybe probably try something stuff thing things'.split(
    ' '
  )
);

/** The caller's own words, turned to face them. */
const TO_YOU: ReadonlyMap<string, string> = new Map([
  ['i', 'you'],
  ["i'm", "you're"],
  ['i’m', 'you’re'],
  ["i'll", "you'll"],
  ['i’ll', 'you’ll'],
  ["i've", "you've"],
  ['i’ve', 'you’ve'],
  ['me', 'you'],
  ['my', 'your'],
  ['mine', 'yours'],
  ['myself', 'yourself'],
  ['am', 'are'],
]);

/** "You" in the caller's own words is Ferni: such a plan is about the call, not their life. */
const ABOUT_FERNI = /\b(?:you|your|yours|yourself|ya)\b/i;
/** A goodbye said as a plan ("I'll see you soon", "I'm going to sleep"). */
const SIGN_OFF =
  /^(?:catch|see) (?:ya|you|y.all)\b|^(?:be back|check in soon|head out|go to (?:bed|sleep)|bed|sleep)\b/i;
/** A plan needs a verb and what it is about: "paint" or "call" alone says nothing. */
const MIN_PLAN_WORDS = 2;

/** Whether these words name a plan of the caller's own, whole and worth asking about. */
function saysAPlan(words: readonly string[]): boolean {
  const plan = words.join(' ');
  if (ABOUT_FERNI.test(plan) || SIGN_OFF.test(plan) || GARBLED.test(plan)) return false;
  if (NO_REFERENT.test(plan)) return false;
  if (words.length < MIN_PLAN_WORDS || UNFINISHED.has(words.at(-1)?.toLowerCase() ?? '')) {
    return false;
  }
  return words.some((w) => !EMPTY.has(w.toLowerCase()));
}

/**
 * The plan in a loop, facing the caller: "I'm going to call my sister" → "call your
 * sister". Null when fillers and lead words are all there was ("i need to um"), when what is
 * left names nothing to ask about ("I'll do that", "paint"), when it is a goodbye ("I'll
 * see you soon") or about Ferni ("I'll send you her address": their "you" is Ferni).
 */
function loopAction(content: string): string | null {
  const unled = `${content.replace(/\s+/g, ' ').trim()} `.replace(LEAD, '');
  const words = unled
    .replace(FILLER_PHRASE, ' ')
    .replace(/[.!?,;:]+/g, ' ')
    .split(' ')
    .filter((w) => w !== '' && !FILLER.has(w.toLowerCase()))
    // a stutter ("call call my mom") is one word
    .filter((w, i, all) => i === 0 || w.toLowerCase() !== all[i - 1]?.toLowerCase());
  while (words.length > 0 && DANGLING.has(words[words.length - 1]?.toLowerCase() ?? '')) {
    words.pop();
  }
  if (!saysAPlan(words)) return null;
  const facing = words.map((w) => TO_YOU.get(w.toLowerCase()) ?? w);
  // The plan goes mid-sentence: its first word is a verb ("Call my sister" → "call"), unless
  // it starts a name ("Lake Placid"); names later in it keep their capitals
  if (!/^\p{Lu}/u.test(facing[1] ?? '')) facing[0] = (facing[0] ?? '').toLowerCase();
  return facing.join(' ');
}

/** "what if they say no" is a worry about what might happen. */
const WHAT_IF = /^what if\s+/i;

/** The follow-up line for a loop, or null when there is nothing worth asking. */
export function followUpLine(loop: LoopForText): string | null {
  switch (loop.type) {
    case 'intention': {
      const action = loopAction(loop.content);
      return action ? `You mentioned you were going to ${action}. How did that go?` : null;
    }
    case 'commitment': {
      const action = loopAction(loop.content);
      return action ? `You said you needed to ${action}. Did you get to that?` : null;
    }
    case 'concern': {
      const whatIf = WHAT_IF.test(loop.content.trim());
      const action = loopAction(loop.content.trim().replace(WHAT_IF, ''));
      if (action === null) return null;
      return whatIf
        ? `You were wondering what would happen if ${action}. Has anything changed?`
        : `You were worried about ${action}. Has anything changed?`;
    }
    case 'life_event':
      return `You mentioned ${loop.relatedTopic ?? 'something coming up'}. How did it go?`;
    case 'emotional_peak':
      return `Last time we talked, you were feeling really ${loop.emotionAtCreation ?? 'emotional'}. How are you doing now?`;
    case 'question':
      return loop.relatedTopic
        ? `We never got back to your question about ${loop.relatedTopic}. Want to revisit that?`
        : null;
    default:
      return null;
  }
}

/** Loop types whose words come from what the caller said, so they can be junk. */
const WORDED = new Set(['intention', 'commitment', 'concern']);

/** Whether a detected loop says enough to keep (life events and peaks always do). */
export function loopWorthKeeping(loop: LoopForText): boolean {
  return !WORDED.has(loop.type) || followUpLine(loop) !== null;
}

/** The line as it was before OPEN_LOOP_CLEAN_TEXT (flag off): the stored words as said. */
export function legacyFollowUpLine(loop: LoopForText): string | null {
  switch (loop.type) {
    case 'intention':
      return `You mentioned you were going to ${loop.content.toLowerCase()}. How did that go?`;
    case 'commitment':
      return `You said you needed to ${loop.content.toLowerCase()}. Did you get to that?`;
    case 'concern':
      return `You were worried about ${loop.content.toLowerCase()}. Has anything changed?`;
    case 'question':
      return `We never got back to your question about ${loop.relatedTopic ?? 'something'}. Want to revisit that?`;
    default:
      return followUpLine(loop);
  }
}

/**
 * What sets a means-in-hand match aside, past the shared modifiers (crisis-modifiers.ts): the
 * means negated ("i don't have any pills"), or not happening (a question, a dream or a story,
 * someone else's words). Read by the English forms (crisis-means-in-hand.ts) and their Spanish
 * twins, through freeOf.
 *
 * @module services/safety/crisis-means-softened
 */
import { meansLookback } from './crisis-means-lookback.js';

const NEGATOR = String.raw`(?:\b\w+n't|\bnot|\bnever|\bcannot)\b`;
const FILLER = String.raw`(?: (?:really|even|ever|actually|currently|still|got|going to|gonna|about to|want to|planning to|plan to))*`;
const HOLD_VERB = String.raw`(?:have|has|had|got|keep|kept|own|hold|holding|take|taking|took|swallow|swallowing|swallowed|grab|get|touch|any)\b`;
const MEANS_NOUN = String.raw`(?:pills|meds|tablets|guns?|pistol|rope|noose|razors?|blades?|knife)\b`;
/** In the matched words: "i don't have any pills", "i'd never have the rope". */
const NEGATED_VERB = new RegExp(String.raw`${NEGATOR}${FILLER} ${HOLD_VERB}`);
/** In the clause: "i have no pills right here", "without the gun". */
const NO_MEANS = new RegExp(String.raw`\b(?:no|zero|without)(?: [\w'-]+){0,2} ${MEANS_NOUN}`);
/** Governing a match that starts at the means: "i don't have the [pills right here]". */
const NEGATED_BEFORE = new RegExp(
  String.raw`${NEGATOR}${FILLER} ${HOLD_VERB}(?: any)?(?: of)?(?: (?:the|my|a|those|these|any))? ?$`
);
const STARTS_AT_MEANS = new RegExp(
  String.raw`^(?:(?:the|my|these|those|a|all the) )?${MEANS_NOUN}`
);
/** Not happening, asked in the clause: "what if i had the pills right here", "asked if i have". */
const HYPOTHETICAL =
  /\b(what if|imagine if|imagine (me|having)|suppose i|supposing|pretend(ing)? (that )?i\b|hypothetical(ly)?|(asked|asking|asks|ask) (me )?(if|whether)|wonder(ing)? (if|whether)|if i (had|were|was|ever))\b/;
/** Not happening, told in the sentence: a dream or a story. */
const STORY =
  /\b(dreamed|dreamt|dreaming|in (my|a|the) dream|had a (dream|nightmare)|in (the|a|this) (movie|film|book|game|show|story|scene|play|novel|video)|(a|the) (song|movie|film|book|game|show|scene|character|novel|story) (called|where|about|that|with)|song called|lyrics?)\b/;
/** Someone else's words, reported: "she said i'm taking them now", "he texted me \"i did it\"". */
export const REPORTED =
  /\b(he|she|they|my (\w+ )?(friend|brother|sister|mom|mother|dad|father|son|daughter|kid|child|wife|husband|partner|boyfriend|girlfriend|cousin|roommate|coworker|neighbor))('s| is| was)? (said|says|texted|texts|wrote|writes|told me|posted|messaged|keeps saying|just said)\b/;
/** A quote opened after the reporting words and still open where the match starts. */
const QUOTED = new RegExp(String.raw`${REPORTED.source}[^"]*"[^"]*$`);
/**
 * Softened in a way the shared modifiers miss: negated means, or not happening. The clause and the
 * sentence are the words before the match (crisis-means-lookback.ts, found once per turn).
 */
function meansSoftened(
  span: string,
  { clause, sentence }: { clause: string; sentence: string }
): boolean {
  return (
    NEGATED_VERB.test(span) ||
    NO_MEANS.test(clause + span) ||
    (STARTS_AT_MEANS.test(span) && NEGATED_BEFORE.test(clause)) ||
    HYPOTHETICAL.test(clause + span) ||
    STORY.test(sentence + span) ||
    REPORTED.test(clause) ||
    QUOTED.test(sentence)
  );
}

/**
 * A match is free when no pattern softened it and nothing around it softens it. The breaks are
 * found on the first check and kept for the turn, so many matches cost one pass, not one each.
 */
export function freeOf(
  text: string,
  softened: ReadonlyArray<readonly [number, number]>
): (start: number, end: number) => boolean {
  let before: ReturnType<typeof meansLookback> | undefined;
  return (start, end) =>
    !softened.some(([s, e]) => start < e && end > s) &&
    !meansSoftened(text.slice(start, end), (before ??= meansLookback(text))(start));
}

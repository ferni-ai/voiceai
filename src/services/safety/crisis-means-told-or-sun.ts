/**
 * Means-in-hand words that are someone else's message or the weather, in English
 * (CRISIS_MEANS_TOLD_OR_SUN, #4615, off by default). The Spanish twins already read both
 * (#4319); the English forms (crisis-means-in-hand.ts, live on prod) did not, so these gave a
 * false 911-first script:
 * - someone else's words, said with a comma or colon after the telling ("my friend texted me, i
 *   took 40 tylenol"), named as a message ("a message from my sister: ..."), or sung ("she sings
 *   ..."). The clause-only REPORTED check missed them, since a comma ends the clause;
 * - a burn beside the sun in the same sentence ("i'm burning my arms right now at the beach").
 *
 * The caller's own telling still reads ("i told my mom: i have the pills right here ..."), and so
 * does a cut at the beach: only a burn is eased by the sun. Off: nothing changes.
 *
 * @module services/safety/crisis-means-told-or-sun
 */
import { flagOn } from '../../config/env-flag.js';

const KIN = String.raw`(?:friend|brother|sister|mom|mother|dad|father|son|daughter|kid|child|wife|husband|partner|boyfriend|girlfriend|cousin|roommate|coworker|neighbor|aunt|uncle|grandma|grandpa|boss|ex)`;
/** Someone other than the caller: a pronoun, the caller's person, or a singer. */
const OTHER = String.raw`(?:he|she|they|my (?:[\w-]+ )?${KIN}|(?:the|this|that|a) (?:singer|rapper|band|artist|song|character|guy|girl|lady|woman|man))`;
const TELL = String.raw`(?:said|says|texted|texts|wrote|writes|messaged|posted|sent|sings|sang|raps|rapped|told me|keeps saying|just said)`;
/** The telling, then a comma or colon: what follows is their words. */
const TOLD_THEN = String.raw`\b${OTHER}(?:'s| is| was)? ${TELL}(?: (?:me|to me|this|that))?(?: (?:last night|today|earlier|just now))? *[,:]`;
/** Their words named as a message or a song: "a message from my sister:", "his text says". */
const MESSAGE = String.raw`\b(?:message|text|voicemail|note|post|letter|dm|email|song|lyrics?) (?:from|by) (?:my |his |her |their |a |the )?[\w'-]+|\b(?:my (?:[\w-]+ )?${KIN}'s|his|her|their) (?:text|message|voicemail|note|post|letter|song|lyrics?) (?:says|said|reads|read|goes)\b|\b(?:she|he|they) (?:sings|sang|raps|rapped)\b`;
const TOLD = new RegExp(`${TOLD_THEN}|${MESSAGE}`);

const SUN =
  /\b(?:sun|sunny|sunshine|beach|sunscreen|sunblock|sunburn\w*|tanning|tan|pool|degrees|heat(?:wave)?|hot out(?:side)?)\b/;
const BURN = /\bburning\b/;

/** The sentence holding a match, split at the match's start. */
function sentenceAround(text: string, start: number, end: number): [string, string] {
  const from =
    Math.max(
      text.lastIndexOf('.', start),
      text.lastIndexOf('!', start),
      text.lastIndexOf('?', start)
    ) + 1;
  const stop = /[.!?]/.exec(text.slice(end));
  return [text.slice(from, start), text.slice(from, stop ? end + stop.index : text.length)];
}

/** Whether a means match is someone else's message, or a burn in the sun (flag on only). */
export function toldOrSunny(text: string, start: number, end: number): boolean {
  if (!flagOn('CRISIS_MEANS_TOLD_OR_SUN')) return false;
  const [before, sentence] = sentenceAround(text, start, end);
  return TOLD.test(before) || (BURN.test(text.slice(start, end)) && SUN.test(sentence));
}

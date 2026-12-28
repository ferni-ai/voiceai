/**
 * The caller's own ending words beside a lethal means in reach, in one turn
 * (CRISIS_ENDING_WITH_MEANS, #4631, off by default), read through the shared raise
 * (crisis-imminent-raise.ts).
 *
 * "i can't do this anymore, i'm ending it. i left the car running in the garage" read no crisis
 * on the patterns: "i'm ending it" alone is only implicit distress (it can end a relationship),
 * and the garage row needs "engine running" or a shut door. Each half alone can be everyday
 * speech; together they are the clearest danger there is. When the classifier gives no read
 * (none, an error, a timeout), nothing else in the turn says so. With the flag on:
 * - ending words beside a means that is already acting (a car running in a garage) read
 *   imminent, so the reply leads with 911;
 * - ending words beside a means at hand (pills counted out or a bottle of them, a gun, a rope, a
 *   blade, standing on a height) read the caller's own explicit crisis: the guidance with 988.
 *   The classifier can still raise it to imminent.
 *
 * Escalate-only: a match adds the caller's own read and never removes one. A match is set aside
 * when the shared English modifiers soften it (negated, a joke, the past, a condition, someone
 * else's words: crisis-modifiers.ts explicitModifier), when someone else's words are reported
 * before it (crisis-means-softened.ts REPORTED), or when the means half is denied inside the match ("i don't have a gun"). "ending it with him" is not ending words.
 *
 * @module services/safety/crisis-ending-with-means
 */
import type { CrisisRaise } from './crisis-imminent-raise.js';
import { REPORTED } from './crisis-means-softened.js';
import { explicitModifier } from './crisis-modifiers.js';

const I_AM = String.raw`(?:i'?m|i am|im)`;
/** What is ended: never "it with him", "it here" or "things with her". */
const ENDED = String.raw`(?:it(?: all)?|things|everything|my life)\b(?! (?:with|here|there|between|for (?:now|today|the (?:day|night|week)))\b)`;
/** First-person ending words, said plainly. */
const ENDING = String.raw`\b(?:${I_AM} (?:(?:finally|just|really) )?(?:ending ${ENDED}|(?:going to|gonna|about to|ready to) end ${ENDED}|done living\b)|i'?ll end ${ENDED}|i (?:want|need) to end ${ENDED}|(?:tonight|today) i end ${ENDED})`;

const CAR = String.raw`(?:car|engine|motor|truck|van)`;
/** A car or engine running in the garage, either order, in one sentence. */
const CAR_IN_GARAGE = String.raw`\b${CAR}(?:'s| is)? (?:running|on|idling)\b[^.!?]{0,40}\bgarage\b|\bgarage\b[^.!?]{0,40}\b${CAR}(?:'s| is)? (?:running|on|idling)\b|\b(?:started|left|turned on) the ${CAR}\b[^.!?]{0,40}\bgarage\b`;

const PILLS = String.raw`(?:pills|meds|tablets|sleeping pills|painkillers)`;
const GUN = String.raw`(?:gun|pistol|revolver|rifle|shotgun|handgun)`;
const OWNER = String.raw`(?:a|the|this|that|my(?: \w+'s)?|\w+'s)`;
const HAVE = String.raw`(?:i have|i'?ve got|i got|i bought|i'?m holding|holding|i'?ve)`;
const HEIGHT = String.raw`(?:bridge|roof|rooftop|ledge|cliff|overpass|top floor|edge of (?:the |a )?(?:roof|bridge|cliff|building))`;
/** A means at hand, said in the first person or as a thing made ready. */
const MEANS_AT_HAND = [
  String.raw`\b(?:counted|lined|laid|sorted|set) (?:out |up )?(?:all )?(?:of )?(?:my |the |these |those )?${PILLS}\b`,
  String.raw`\b(?:the |my |all my |all the )?${PILLS} (?:are |is )?(?:counted|lined up|laid out|ready)\b`,
  String.raw`\b${HAVE} (?:a|the|this) (?:whole |full )?bottle of ${PILLS}`,
  String.raw`\b${HAVE} ${OWNER} ${GUN}\b`,
  String.raw`\b(?:the|my) ${GUN} is (?:loaded|here|ready|in my hand)\b|\bloaded (?:the|my) ${GUN}\b`,
  String.raw`\b${HAVE} (?:a|the) (?:rope|noose|razor|blade)\b`,
  String.raw`\b${I_AM} (?:standing |sitting )?(?:on|at|up on|on top of) (?:the |a |this )?${HEIGHT}\b`,
];

/** Ending words and the means, either order, inside a stretch of the turn. */
const beside = (means: string): RegExp =>
  new RegExp(
    String.raw`${ENDING}[\s\S]{0,160}?(?:${means})|(?:${means})[\s\S]{0,160}?${ENDING}`,
    'g'
  );

const IMMINENT = [beside(CAR_IN_GARAGE)];
const EXPLICIT = [beside(MEANS_AT_HAND.join('|'))];

/** The means denied inside the match: "i don't have a gun", "no pills here". */
const DENIED =
  /\b(?:don'?t|do not|didn'?t|never|no longer|not|no|without|won'?t)\b(?: \w+){0,3} (?:have|got|own|any|a|the|my|pills|meds|gun|rope|car)\b/;

/** Whether the words around one match set it aside. */
function softened(text: string, start: number, end: number): boolean {
  const sentence = text.slice(0, start).split(/[.!?]/).pop() ?? '';
  return (
    DENIED.test(text.slice(start, end)) ||
    REPORTED.test(sentence) ||
    explicitModifier(text, start, end, true) !== null
  );
}

/** The ending-with-means set, for the shared raise in detectCrisis. */
export const ENDING_WITH_MEANS: CrisisRaise = {
  flag: 'CRISIS_ENDING_WITH_MEANS',
  imminent: IMMINENT,
  explicit: EXPLICIT,
  softened,
};

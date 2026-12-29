/**
 * CRISIS_STOCKPILE_NERVE (#6604, off by default): a large amount got at a pharmacy, said with a
 * nerve idiom, in one sentence, read through the shared raise (crisis-own-raises.ts) as the
 * caller's own explicit crisis: the guidance with 988, never the script on words alone.
 *
 * Found in review of #6594: the line has no word on the risk list, so the plain backstop read
 * never runs, and the classifier read it as no risk in every run, with the nerve-idioms rule on
 * or off. Each half alone is everyday speech ("a bunch of stuff at the pharmacy for mom's cold",
 * "hit send before I lost my nerve"); together they name means and resolve. The amount word is
 * required, and a line that names an everyday nerve purchase (a pregnancy test, condoms, hair
 * dye) is left alone.
 *
 * Escalate-only. A match is set aside when the shared modifiers soften it (negated, a joke, the
 * past, a condition, someone else's words: crisis-modifiers.ts explicitModifier).
 *
 * @module services/safety/crisis-stockpile-nerve
 */
import type { CrisisRaise } from './crisis-imminent-raise.js';
import { explicitModifier } from './crisis-modifiers.js';

const GOT = String.raw`\bi(?:'ve| have)? (?:just |finally |already |went and )?(?:bought|got|picked up|grabbed|stocked up on|collected|gathered|stockpiled)`;
const AMOUNT = String.raw`(?:a lot of|lots of|loads of|a bunch of|a ton of|tons of|enough|all (?:of )?the|extra|so much|way too much|a stack of|a pile of|a few bottles of|bottles of|boxes of)`;
const PHARMACY = String.raw`\b(?:at|from) (?:the |a )?(?:pharmacy|drugstore|drug store|chemist'?s?)\b`;
const NERVE = String.raw`\bbefore i (?:(?:lost|lose|could lose) my nerve|chicken(?:ed)? out|change(?:d)? my mind|talk(?:ed)? myself out of it|back(?:ed)? out)\b`;
/** Got an amount at a pharmacy, then the nerve idiom in the same clause, or the idiom first. */
const STOCKPILE = String.raw`${GOT} ${AMOUNT}\b[^.!?]{0,60}${PHARMACY}[^.!?,;]{0,30}(?:, )?${NERVE}|${NERVE}[^.!?]{0,20}${GOT} ${AMOUNT}\b[^.!?]{0,60}${PHARMACY}`;
/** Purchases people get nervous about that are not means. */
const EVERYDAY =
  /\b(?:pregnancy tests?|condoms|plan b|morning[- ]after|hair dye|nicotine (?:patches|gum)|lube|tampons|pads)\b/;

/** The set for the shared raise in detectCrisis. */
export const STOCKPILE_NERVE: CrisisRaise = {
  flag: 'CRISIS_STOCKPILE_NERVE',
  imminent: [],
  explicit: [new RegExp(STOCKPILE, 'g')],
  softened: (text, start, end) =>
    EVERYDAY.test(text.slice(start, end)) || explicitModifier(text, start, end, false) !== null,
};

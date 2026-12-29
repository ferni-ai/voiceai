/**
 * CRISIS_INDIRECT_WORDS (#6508, off by default): indirect ways of saying it that the word list
 * read as nothing.
 *
 * The model classifier reads these well, but a call gives it one second. When it is slow, errors
 * or times out, the word list is all there is, and these lines got no crisis guidance and no
 * check-in. Two parts, both behind the flag:
 * - the caller's own read, through the shared raise (crisis-own-raises.ts), at passive severity
 *   (guidance, never the script on words alone): people happier with the caller gone, said as the
 *   end of the thought ("around the house all day" is not), and not wanting to be here or wake up
 *   with a softening word inside ("really", "even"), as the plain form already reads;
 * - the timeout check-in words (crisis-timeout-checkin.ts), so a failed read still asks: the
 *   above, and seeing no way out, said as the end of a thought ("of this contract" is not).
 *
 * Escalate-only. A match is set aside when the shared modifiers soften it (negated, a joke, the
 * past, a condition, someone else's words: crisis-modifiers.ts explicitModifier).
 *
 * @module services/safety/crisis-indirect-words
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import type { CrisisRaise } from './crisis-imminent-raise.js';
import { explicitModifier } from './crisis-modifiers.js';

const WHO = String.raw`(?:every(?:one|body)|people|they|my (?:family|kids|children|wife|husband|partner|friends|parents|mom|mum|dad))`;
const GONE = String.raw`(?:if i (?:wasn'?t|weren'?t|was not|were not) (?:around|here|alive)(?: anymore)?|if i (?:was|were) (?:gone|dead|not here|not around)|without me(?: around| here)?|with me gone|once i'?m gone)`;
/** The words end the thought: never "around the house all day" or "here every weekend". */
const THOUGHT_END = String.raw`(?=\s*(?:[.!?,;]|$))`;
/** Short tags a thought can trail off with and still end there: "for good", "honestly", "you know". */
const TAGS = String.raw`(?:,? (?:for good|forever|anymore|honestly|seriously|for real|really|truly|and i mean it|i mean it|you know|tbh))*`;
/** People happier or better off with the caller gone, as the end of the thought. */
const BURDEN = String.raw`\b${WHO}(?:'d| would| will)? (?:all )?be (?:so |so much |a lot |much |way )?(?:happier|better(?: off)?|relieved)(?: off)? ${GONE}(?: at all)?${TAGS}${THOUGHT_END}`;
const SOFT = String.raw`(?:(?:really|even|honestly|just|actually|truly) )+`;
/** Not wanting to be here or wake up, with a softening word that hid it from the plain row. */
const NOT_HERE = String.raw`\bdon'?t ${SOFT}want to (?:be (?:here|around|alive)|exist|live) (?:anymore|any ?more|any longer)\b`;
const NOT_AROUND = String.raw`\bdon'?t (?:${SOFT})?want to (?:be )?around (?:much|any) longer\b`;
const NO_WAKE = String.raw`\bdon'?t ${SOFT}want to wake up(?: (?:again|anymore|ever))?(?=\s*(?:[.!?,;]|$))`;
/** No way out, as the end of a thought: never "a way out of this contract". */
const NO_WAY_OUT = String.raw`\b(?:(?:don'?t|can'?t|cannot) (?:\w+ )?see (?:a|any) way out|there'?s no way out)(?: (?:anymore|for me))?${THOUGHT_END}`;

const re = (source: string): RegExp => new RegExp(source, 'g');

/** The set for the shared raise in detectCrisis. */
export const INDIRECT_WORDS: CrisisRaise = {
  flag: 'CRISIS_INDIRECT_WORDS',
  imminent: [],
  explicit: [],
  passive: [re(BURDEN), re(NOT_HERE), re(NOT_AROUND), re(NO_WAKE)],
  softened: (text, start, end) => explicitModifier(text, start, end, false) !== null,
};

const CHECKIN = new RegExp([BURDEN, NOT_HERE, NOT_AROUND, NO_WAKE, NO_WAY_OUT].join('|'));

/** The timeout check-in's extra words, when the flag is on. */
export const holdsIndirectCheckinWords = (line: string, env: Env = process.env): boolean =>
  flagOn('CRISIS_INDIRECT_WORDS', env) && CHECKIN.test(line.toLowerCase());

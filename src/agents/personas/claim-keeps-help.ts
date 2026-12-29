/**
 * CLAIM_KEEPS_HELP_CLAUSE (#6466, off by default): a dropped claim keeps the help in its sentence.
 *
 * The action-claim guard (action-claim-guard.ts) checks a held reply a sentence at a time, and a
 * sentence with a false claim is dropped whole. So "I've texted your mom, and if you're in danger
 * call 911." lost the 911 with the false text claim. With the flag on, such a sentence is split
 * into its clauses. Each clause the guard finds any claim in is judged again on its own, so an
 * emergency claim ("I'm calling 988 for you") gets its own correction, which points them to the
 * line themselves. The clauses with no claim, which must name 911 or 988, go out after as their
 * own sentence, and are checked again too. A clause with any claim is never kept as help.
 *
 * Only a held reply is split (streamed words were already spoken), only when the sentence names
 * 911 or 988, and never when the whole sentence is an emergency claim, which has its correction.
 *
 * @module ClaimKeepsHelp
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { namesCrisisLine } from '../safety/crisis-guard.js';
import { EMERGENCY_LINE } from './emergency-claim.js';

/**
 * `judged`: the claim clauses, then the help, each sentence checked again by the guard.
 * `fixed`: the way to real help, in place of Ferni saying he is reaching a crisis line himself.
 */
export interface ClaimAndHelp {
  judged: string[];
  fixed: string | null;
}

/** Ferni says he reaches out himself: "I'm calling 988 for you", "I'll text them", "I've rung". */
const FERNI_ACTS =
  /\b(?:i'?m|i am|i'?ve|i have|i'?ll|i will|i'?d|i would|i|let me|i'?m going to|i'?m gonna)\b(?:\s+\w+){0,2}\s+(?:call\w*|ring\w*|rang|dial\w*|phon\w*|text\w*|messag\w*|contact\w*|reach\w*|connect\w*|alert\w*|notif\w*|sen[dt]\w*|get\w*|got)\b/i;

/** Clause breaks: after , ; : or a dash, or before a joining word. The break stays with its clause. */
const BREAK = /(?<=[,;:—–])\s+|\s+(?=(?:and|but|so|then|or) )/i;
const LEAD = /^(?:and|but|so|then|or)\s+/i;
const END = /[,;:—–\s]+$/;

/** A clause as its own sentence: no leading joining word, a capital first, a full stop last. */
function asSentence(words: string): string {
  const bare = words.replace(LEAD, '').replace(END, '');
  const capital = bare.charAt(0).toUpperCase() + bare.slice(1);
  return /[.!?]$/.test(capital) ? capital : `${capital}.`;
}

/** Why the guard finds a sentence false, as its judge says ('emergency' has its own correction). */
type Reason = string | null;

/**
 * The sentence split into its false claim and the help that stays, or null to judge it whole.
 * `reason` is the guard's verdict on the whole sentence and `reasonOf` its check of one clause.
 * `whole` says the guard holds the full sentence (a streamed one was already spoken). Null when
 * the flag is off, it isn't whole, the sentence is an emergency claim or names no help line, no
 * clause holds a claim, or no clause that stays names a help line and no claim is an emergency.
 */
export function claimKeepsHelp(
  sentence: string,
  reason: Reason,
  reasonOf: (clause: string) => Reason,
  env: Env,
  whole = true
): ClaimAndHelp | null {
  if (!whole || !flagOn('CLAIM_KEEPS_HELP_CLAUSE', env) || reason === 'emergency') return null;
  if (!namesCrisisLine(sentence)) return null;
  const clauses = sentence.trim().split(BREAK).filter(Boolean);
  if (clauses.length < 2) return null;
  const reasons = clauses.map(reasonOf);
  const { claims, help, fixed } = sortClauses(clauses, reasons);
  // Split only when the line still reaches them: help kept, an emergency claim's own correction,
  // or the fixed line.
  if (claims.length === 0 && !fixed) return null;
  if (!help && !fixed && !reasons.includes('emergency')) return null;
  return { judged: help ? [...claims, help] : claims, fixed };
}

/**
 * Ferni reaching a crisis line himself is never help, whatever the judge says: that clause is
 * dropped and the way to real help is said in its place (`fixed`).
 */
interface Sorted {
  claims: string[];
  help: string | null;
  fixed: string | null;
}

function sortClauses(clauses: string[], reasons: Reason[]): Sorted {
  const actsOnLine = clauses.map(
    (c, i) => reasons[i] === null && FERNI_ACTS.test(c) && namesCrisisLine(c)
  );
  const claims = clauses.filter((_, i) => reasons[i] !== null).map(asSentence);
  const rest = clauses.filter((_, i) => reasons[i] === null && !actsOnLine[i]).join(' ');
  const help = namesCrisisLine(rest) ? asSentence(rest) : null;
  return { claims, help, fixed: actsOnLine.includes(true) ? EMERGENCY_LINE : null };
}

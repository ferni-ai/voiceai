/**
 * CLAIM_KEEPS_HELP_CLAUSE (#6466, off by default): a dropped claim keeps the help in its sentence.
 *
 * The action-claim guard (action-claim-guard.ts) checks a held reply a sentence at a time, and a
 * sentence with a false claim is dropped whole. So "I've texted your mom, and if you're in danger
 * call 911." lost the 911 with the false text claim. With the flag on, such a sentence is split
 * into its clauses: the clauses the guard finds false are the claim, judged as before, and the
 * rest, which must name 911 or 988, goes out after it as its own sentence.
 *
 * Only a held reply is split (streamed words were already spoken), only when the sentence names
 * 911 or 988, and never for an emergency claim ("I've called 911"), which has its own correction.
 *
 * @module ClaimKeepsHelp
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { namesCrisisLine } from '../safety/crisis-guard.js';

/** The claim's own words and the help that goes out after it. */
export interface ClaimAndHelp {
  claim: string;
  help: string;
}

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
 * clause alone is a false claim, or the clauses that stay name no help line.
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
  const falseOnes = clauses.map((clause) => {
    const why = reasonOf(clause);
    return why !== null && why !== 'emergency';
  });
  const claim = clauses.filter((_, i) => falseOnes[i]);
  const rest = clauses.filter((_, i) => !falseOnes[i]);
  if (claim.length === 0 || rest.length === 0 || !namesCrisisLine(rest.join(' '))) return null;
  return { claim: asSentence(claim.join(' ')), help: asSentence(rest.join(' ')) };
}

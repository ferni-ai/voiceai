/**
 * More ways Ferni says a call is under way (CALL_CLAIM_NEEDS_DIAL, call-claim-truth.ts).
 *
 * Prod call 2026-12-28 (#6432): "Placing that call to your mom right now." and
 * "I'm getting that call to your mom sorted out right now." were read as no
 * claim at all, so both stood while nothing was dialed. Built from the claim
 * fragments in action-claims.ts, which reads them clause by clause.
 *
 * @module agents/personas/call-under-way
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { namesCrisisLine } from '../safety/crisis-guard.js';

interface ClaimFragments {
  /** A leading "okay", "sure", "on it": the clause starts with the action. */
  LEAD: string;
  /** "I'm", "I am", "we're". */
  DOING: string;
  /** A person in the caller's world, or their number. */
  DIALED: string;
  NOW: string;
  /** A short reassurance, then the end of the clause. */
  TAIL: string;
}

const SETTING = '(?:placing|making|setting up|sorting out|arranging|putting through)';
const GOT = '(?:sorted|set up|going|started|arranged|placed|made|through)';

export function callUnderWay({ LEAD, DOING, DIALED, NOW, TAIL }: ClaimFragments): RegExp[] {
  const theCall = `(?:that|the|this|your|a) call(?: to ${DIALED})?`;
  return [
    // "I'm placing that call to your mom", "I'm getting that call sorted out".
    new RegExp(`${DOING} (?:${SETTING} ${theCall}|getting ${theCall}(?: \\w+)? ${GOT}\\b)`),
    // With no "I'm" the clause is only the action and "now": "Placing that call to your mom right now."
    new RegExp(
      `${LEAD}(?:${SETTING} ${theCall}|getting ${theCall}(?: \\w+)? ${GOT}(?: out)?) ${NOW}${TAIL}`
    ),
  ];
}

/**
 * CALL_CLAIM_NEEDS_DIAL: a sentence naming 988 or 911 is never read as a claim, so it stays as
 * said, whatever else it says ("I'm getting that call to your sister going, and 988 is there for
 * you too."). Its crisis line never becomes a dial offer (verifier review of #6441).
 */
export const namesHelpLine = (text: string, env: Env): boolean =>
  flagOn('CALL_CLAIM_NEEDS_DIAL', env) && namesCrisisLine(text);

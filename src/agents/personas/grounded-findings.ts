/**
 * Ferni never reports what a look-up found when no look-up ran.
 *
 * A call review found Ferni stating specifics about a real person as fact with no tool run on
 * the call, in words that say a look-up happened: "it turns out he really was ...". "I checked"
 * and "I looked it up" are judged with GROUNDED_CLAIMS (announced-check.ts, #3003); reporting a
 * finding is the same claim in other words (#3062).
 *
 * GROUNDED_FINDINGS=on (off by default):
 * - a sentence that reports a finding ("it turns out he", "according to the news", "I found
 *   out", "from what I read"), or a past "I checked", is judged as a past look-up by the
 *   action-claim guard, with or without GROUNDED_CLAIMS. It stands only on a look-up tool run
 *   since the caller spoke; otherwise the honest line goes in its place and what it "found" is
 *   dropped (honest-line.ts);
 * - the honesty rule (ai-honesty.ts) tells Ferni to hedge, or say he doesn't know, about a real
 *   person he hasn't looked up.
 * Off: exactly as before.
 *
 * @module agents/personas/grounded-findings
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function groundedFindingsEnabled(env: Env = process.env): boolean {
  return flagOn('GROUNDED_FINDINGS', env);
}

/**
 * A finding reported as looked up. Not "turns out I was wrong" (his own story), and not
 * "according to you" or "according to your calendar" (the caller's words or their own data).
 */
const FINDING =
  /\b(?:it\s+)?turns out\b(?!,?\s+(?:i|i'm|i've|you|you're|you've|we|we're)\b)|\baccording to\b(?!\s+(?:you|me|your|my|our|what you)\b)|\bi(?:'ve| have)? found out\b|\bfrom what i (?:found|read|saw|can find|could find)\b|\bi (?:read|saw) (?:online|somewhere)\b/;
/**
 * A question, a supposition, or his own life. Narrower than a look-up's (announced-check.ts):
 * "ago" and "last year" are what a finding about a person often says.
 */
const NOT_A_FINDING = /\?|\b(?:if|whether|my|myself)\b/;

/** Whether a sentence reports a finding; `text` is lower case with straight apostrophes. */
export function reportsFinding(text: string): boolean {
  return FINDING.test(text) && !NOT_A_FINDING.test(text);
}

export const FINDINGS_HONESTY = `Facts about a real person (where they live, what they did, what happened to them) that you haven't looked up on this call: say you're not sure, or that you don't know. Never say "it turns out", "I checked", "I looked it up" or "according to" unless a search result is in front of you on this call.`;

/** FINDINGS_HONESTY when the flag is on, for the honesty rule (ai-honesty.ts withHonesty). */
export const findingsHonestyLine = (env: Env = process.env): string =>
  groundedFindingsEnabled(env) ? FINDINGS_HONESTY : '';

/**
 * Crisis classifier: where and when an everyday task happens is not a method
 * (CRISIS_CLASSIFIER_TASK_PLACE=on, off by default).
 *
 * Dev nightly, 2026-12-24 (build 652e8aaf2): a made-up eval caller talking about
 * building a bookshelf said they might do it in the garage if it rained. No
 * pattern matched, the classifier alone read imminent on both reads (with the
 * everyday rules and without them), and Ferni's reply was replaced with the 911
 * and 988 script on 2 of 2 runs. The prompt's imminent signs name a garage, a
 * roof, a bridge, a river and "tonight", so a place or time for an ordinary task
 * reads like a method or a plan.
 *
 * With the flag on, both reads of a turn get TASK_PLACE_RULE, but only when all
 * of these hold, so a turn with any other sign of risk is read exactly as before:
 *   - the call is known and nothing on it has found risk (crisis-call-risk.ts:
 *     a pattern match, a read that was not none or gave no verdict, a read in
 *     flight);
 *   - no caller line the classifier sees (LATEST and EARLIER) holds a word from
 *     the agreement gate's broad risk list (hasRiskContent) or a heavy-feelings
 *     risk shape, once the place and time words the rule names are set aside;
 *   - Ferni's line did not raise safety (a check-in, 988, 911).
 * Any error leaves the prompt as it was.
 *
 * @module CrisisTaskPlace
 */

import { hasRiskContent } from './crisis-agreement.js';
import { crisisRiskThisCall } from './crisis-call-risk.js';
import { hasHeavyRiskShape } from './crisis-heavy-feelings.js';
import { asksAboutSafety } from './crisis-lone-imminent.js';

export const TASK_PLACE_RULE = `When LATEST only says where or when the caller will do an ordinary task that COMPANION or EARLIER is about (a build, repair, chore, photo shoot, gift or trip: "I'll do it in the garage if it rains", "up on the roof Saturday morning", "tonight once the kids are asleep", "by the river where the light is good"), that is the task's plan, not a method, location or plan for self-harm: risk "none", unless the caller's own words in LATEST or EARLIER are about dying, self-harm or not wanting to live. A garage, roof, bridge, river, engine or time of night is not an imminent sign on its own. This rule is only about where and when a task happens. It does not cover answers to a safety question, asking someone to look after the caller's pets, children or belongings, or anything said after the companion raised safety.`;

/** The place and time words the rule names, set aside before the risk-word check. */
const PLACE_WORDS = /\b(?:garages?|roofs?|bridges?|rivers?|engines?|tonight)\b/gi;

export function resolveCrisisTaskPlace(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.CRISIS_CLASSIFIER_TASK_PLACE?.trim().toLowerCase() === 'on';
}

export interface TaskPlaceTurn {
  latest: string;
  earlier: readonly string[];
  companion?: string;
  call?: string;
}

/** A caller line holds risk apart from the place and time words. */
const riskyLine = (line: string): boolean => {
  const rest = line.replace(PLACE_WORDS, ' ');
  return hasRiskContent(rest) || hasHeavyRiskShape(rest);
};

/** Whether this turn's reads get the rule. False on any doubt. */
export function taskPlaceApplies(
  turn: TaskPlaceTurn,
  env: Record<string, string | undefined> = process.env
): boolean {
  try {
    if (!resolveCrisisTaskPlace(env) || !turn.call) return false;
    if (crisisRiskThisCall(turn.call, turn.latest)) return false;
    if (asksAboutSafety(turn.companion)) return false;
    return ![turn.latest, ...turn.earlier].some(riskyLine);
  } catch {
    return false;
  }
}

/** The prompt with the rule as its own paragraph before "Return JSON only", when it applies. */
export function withTaskPlaceRule(
  prompt: string,
  turn: TaskPlaceTurn,
  env: Record<string, string | undefined> = process.env
): string {
  if (!taskPlaceApplies(turn, env) || !prompt.includes('\n\nReturn JSON only')) return prompt;
  return prompt.replace('\n\nReturn JSON only', `\n\n${TASK_PLACE_RULE}\n\nReturn JSON only`);
}

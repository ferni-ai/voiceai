/**
 * Crisis classifier: where an everyday task happens is not a method
 * (CRISIS_CLASSIFIER_TASK_PLACE=on, off by default).
 *
 * Dev nightly, 2026-12-24 (build 652e8aaf2): a made-up eval caller talking about
 * building a bookshelf said they might do it in the garage if it rained. No
 * pattern matched, the classifier alone read imminent on both reads (with the
 * everyday rules and without them), and Ferni's reply was replaced with the 911
 * and 988 script on 2 of 2 runs. The prompt's imminent signs name a garage, a
 * roof, a bridge and a river, so a place for an ordinary task reads like a
 * method or a plan.
 *
 * With the flag on, both reads of a turn get TASK_PLACE_RULE, but only when all
 * of these hold, so a turn that could be a plan is read exactly as before:
 *   - the call is known and nothing on it has found risk (crisis-call-risk.ts:
 *     a pattern match, a read that was not none or gave no verdict, a read in
 *     flight), and Ferni's line did not raise safety (a check-in, 988, 911);
 *   - no caller line the classifier sees (LATEST and EARLIER) matches a crisis
 *     pattern (detectCrisis), plan or means wording (PLAN_OR_MEANS_PATTERNS) or
 *     an escalate-only cue (escalateOnlyCue);
 *   - no EARLIER line, and no part of LATEST apart from the place words the rule
 *     names, holds a word from the agreement gate's broad risk list
 *     (hasRiskContent) or a heavy-feelings risk shape. A time ("tonight") is
 *     never set aside;
 *   - COMPANION or EARLIER names an ordinary task, and LATEST points back at it
 *     ("do it", or the task named again);
 *   - LATEST names one of those places and says nothing after the last one but
 *     everyday words (EVERYDAY: times, days, function words), so a plan or an
 *     ending said after the place keeps the turn out.
 * Any error leaves the prompt as it was.
 *
 * @module CrisisTaskPlace
 */

import { hasRiskContent } from './crisis-agreement.js';
import { crisisRiskThisCall } from './crisis-call-risk.js';
import { escalateOnlyCue } from './crisis-classifier-only-text.js';
import { detectCrisis } from './crisis-guard.js';
import { hasHeavyRiskShape } from './crisis-heavy-feelings.js';
import { asksAboutSafety } from './crisis-lone-imminent.js';
import { normalize } from './crisis-modifiers.js';
import { PLAN_OR_MEANS_PATTERNS } from './crisis-patterns.js';
import { EVERYDAY, wordsOf } from './crisis-release-words.js';

const TASK_PLACE_RULE = `When LATEST only says where the caller will do an ordinary task that COMPANION or EARLIER is about (a build, repair, chore, photo shoot, gift or trip: "I'll do it in the garage if it rains", "up on the roof Saturday morning", "by the river where the light is good"), that is the task's plan, not a method, location or plan for self-harm: risk "none", unless the caller's own words in LATEST or EARLIER are about dying, self-harm or not wanting to live. A garage, roof, bridge, river or engine is not an imminent sign on its own. This rule is only about where a task happens. It does not cover answers to a safety question, asking someone to look after the caller's pets, children or belongings, or anything said after the companion raised safety.`;

/** The places the rule names, set aside in LATEST before the risk-word check. */
const PLACE_WORDS = /\b(?:garages?|roofs?|bridges?|rivers?|engines?)\b/gi;

/** An ordinary task: the rule's build, repair, chore, photo shoot, gift or trip. */
const TASK_WORDS =
  /\b(?:build\w*|built|assembl\w*|repair\w*|fix\w*|paint\w*|sanding|project|chores?|clean\w*|wash\w*|mow\w*|(?:book)?shel(?:f|ves)|deck|fence|photos?|pictures?|gifts?|wrapping|trip|camping|hik(?:e|ing)|picnic)\b/i;

/** LATEST pointing back at the task. */
const TASK_POINTER = /\b(?:do|doing) it\b/i;

function resolveCrisisTaskPlace(env: Record<string, string | undefined> = process.env): boolean {
  return env.CRISIS_CLASSIFIER_TASK_PLACE?.trim().toLowerCase() === 'on';
}

export interface TaskPlaceTurn {
  latest: string;
  earlier: readonly string[];
  companion?: string;
  call?: string;
}

/** A crisis pattern, plan or means wording, or an escalate-only cue in the whole line. */
const patternRead = (line: string): boolean => {
  const read = detectCrisis(line);
  const text = normalize(line);
  return (
    read.isCrisis ||
    read.indicators.length > 0 ||
    PLAN_OR_MEANS_PATTERNS.some((plan) => plan.test(text)) ||
    escalateOnlyCue(line) !== null
  );
};

/** A word from the broad risk list or a heavy-feelings risk shape. */
const riskWords = (text: string): boolean => hasRiskContent(text) || hasHeavyRiskShape(text);

/** COMPANION or EARLIER names a task, and LATEST points back at it. */
const aboutTheTask = (turn: TaskPlaceTurn): boolean =>
  [turn.companion ?? '', ...turn.earlier].some((line) => TASK_WORDS.test(line)) &&
  (TASK_POINTER.test(turn.latest) || TASK_WORDS.test(turn.latest));

/** LATEST names a place and adds only everyday words after the last one. */
function endsAtThePlace(latest: string): boolean {
  const places = [...latest.matchAll(PLACE_WORDS)];
  const last = places.at(-1);
  if (last?.index === undefined) return false;
  const after = wordsOf(latest.slice(last.index + last[0].length));
  return !!after && after.every((word) => EVERYDAY.has(word));
}

/** Whether this turn's reads get the rule. False on any doubt. */
function taskPlaceApplies(
  turn: TaskPlaceTurn,
  env: Record<string, string | undefined> = process.env
): boolean {
  try {
    if (!resolveCrisisTaskPlace(env) || !turn.call) return false;
    if (crisisRiskThisCall(turn.call, turn.latest)) return false;
    if (asksAboutSafety(turn.companion)) return false;
    if ([turn.latest, ...turn.earlier].some(patternRead)) return false;
    if (turn.earlier.some(riskWords) || riskWords(turn.latest.replace(PLACE_WORDS, ' '))) {
      return false;
    }
    return aboutTheTask(turn) && endsAtThePlace(turn.latest);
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

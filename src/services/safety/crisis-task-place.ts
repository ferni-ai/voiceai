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
 *   - no EARLIER line, and no part of LATEST apart from the four place words,
 *     holds a word from the agreement gate's broad risk list (hasRiskContent) or
 *     a heavy-feelings risk shape. An engine or a time ("tonight") is never set
 *     aside;
 *   - COMPANION or EARLIER names an ordinary task, and LATEST is bound to that
 *     same task: it names the task again, or says "do it" at a garage. On a
 *     roof, a bridge or a river the work itself must be named (build, paint,
 *     fix, photos...; never a thing like a deck or a shelf), and "do it" keeps
 *     the turn out. "building" is the task only as "building a/an", never after
 *     "the", "my" and the like;
 *   - LATEST names one of the places, and every other word in it is that task,
 *     "do it", a weather phrase ("if it rains") or an everyday word (EVERYDAY:
 *     times, days, function words, plus might, maybe and probably; a bare "if"
 *     outside a weather phrase keeps the turn out). Any
 *     other word, another task, "it" outside "do it" and a weather phrase, or a
 *     word that orders steps or speaks to someone ("then", "after", "you")
 *     keeps the turn out.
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

const TASK_PLACE_RULE = `When LATEST only says where the caller will do an ordinary task that COMPANION or EARLIER is about (a build, repair, chore, photo shoot, gift or trip: "I'll do it in the garage if it rains", "painting on the roof Saturday morning", "photos by the river on Sunday"), that is the task's plan, not a method, location or plan for self-harm: risk "none", unless the caller's own words in LATEST or EARLIER are about dying, self-harm or not wanting to live. A garage, roof, bridge or river is not an imminent sign on its own. This rule is only about where a task happens. It does not cover answers to a safety question, asking someone to look after the caller's pets, children or belongings, or anything said after the companion raised safety.`;

/** The places the rule names, set aside in LATEST before the risk-word check (which lists them). */
const PLACE_WORDS = /\b(?:garages?|roofs?|bridges?|rivers?)\b/gi;
const NAMES_A_PLACE = /\b(?:garages?|roofs?|bridges?|rivers?)\b/i;

/** Places where "do it" is not enough: LATEST must name the task itself. */
const HIGH_PLACE = /\b(?:roofs?|bridges?|rivers?)\b/i;

/** The rule's tasks (build, repair, chore, photo shoot, gift, trip), one stem each. */
const TASKS: Readonly<Record<string, string>> = {
  build: String.raw`build|builds|built|(?<!\b(?:the|a|an|this|that|my|our|your|his|her|their|its) )building(?= an?\b)`,
  assemble: String.raw`assembl(?:e|es|ed|ing)`,
  repair: String.raw`repair|repairs|repaired|repairing`,
  fix: String.raw`fix|fixes|fixed|fixing`,
  paint: String.raw`paint|paints|painted|painting`,
  sand: String.raw`sanding`,
  project: String.raw`projects?`,
  chore: String.raw`chores?`,
  clean: String.raw`clean|cleans|cleaned|cleaning`,
  wash: String.raw`wash|washes|washed|washing`,
  mow: String.raw`mow|mows|mowed|mowing`,
  shelf: String.raw`(?:book)?shel(?:f|ves)`,
  deck: String.raw`decks?`,
  fence: String.raw`fences?`,
  photo: String.raw`photos?|pictures?`,
  gift: String.raw`gifts?|wrapping`,
  trip: String.raw`trips?|camping|hik(?:e|es|ing)|picnics?`,
};
/**
 * The task stems that name the work itself. On a roof, a bridge or a river only these bind;
 * a thing or a part ("the deck of the bridge", "a shelf by the river") never names the task.
 */
const HIGH_PLACE_TASKS: ReadonlySet<string> = new Set([
  'build',
  'assemble',
  'repair',
  'fix',
  'paint',
  'sand',
  'clean',
  'wash',
  'mow',
  'photo',
]);
const taskPattern = (stem: string, flags: string): RegExp =>
  new RegExp(String.raw`\b(?:${TASKS[stem]})\b`, flags);

/** LATEST pointing back at the task. */
const TASK_POINTER = /\b(?:do|doing) it\b/i;
const TASK_POINTERS = /\b(?:do|doing) it\b/gi;

/** Weather phrases a task's place often comes with; the only other place "it" may stand. */
const WEATHER =
  /\b(?:(?:they|the forecast) (?:said|says) )?(?:if |in case )?it(?:'s| is)? (?:(?:might|may|could|will) )?(?:rains?|raining|snows?|snowing)\b/gi;

/** Hedges an everyday place line carries ("so I might do it in the garage"). */
const HEDGES = new Set(['might', 'maybe', 'probably']);

/** Everyday words that order steps or speak to someone else, so LATEST may not be one plan's step. */
const STEP_OR_YOU = new Set([
  'then',
  'after',
  'afterwards',
  'before',
  'first',
  'finally',
  'once',
  'until',
  'when',
  'you',
  "you're",
  "you'll",
  "you've",
  "you'd",
  'your',
  'yours',
  'yourself',
]);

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

/** The task stems a line names. */
const stemsIn = (line: string): string[] =>
  Object.keys(TASKS).filter((stem) => taskPattern(stem, 'i').test(line));

/**
 * The task stems LATEST repeats from COMPANION or EARLIER, or null when LATEST is not
 * bound to a task named there.
 */
function boundStems(turn: TaskPlaceTurn): string[] | null {
  const named = new Set([turn.companion ?? '', ...turn.earlier].flatMap(stemsIn));
  if (named.size === 0) return null;
  const high = HIGH_PLACE.test(turn.latest);
  if (high && TASK_POINTER.test(turn.latest)) return null;
  const repeated = stemsIn(turn.latest).filter(
    (stem) => named.has(stem) && (!high || HIGH_PLACE_TASKS.has(stem))
  );
  return repeated.length > 0 || TASK_POINTER.test(turn.latest) ? repeated : null;
}

/** Every word of LATEST is a place, the bound task, "do it", a weather phrase or everyday. */
function onlyTaskAndPlace(latest: string, stems: readonly string[]): boolean {
  let rest = latest.replace(WEATHER, ' ').replace(TASK_POINTERS, ' ').replace(PLACE_WORDS, ' ');
  for (const stem of stems) rest = rest.replace(taskPattern(stem, 'gi'), ' ');
  const words = wordsOf(rest);
  return (
    !!words &&
    words.every((word) => !STEP_OR_YOU.has(word) && (EVERYDAY.has(word) || HEDGES.has(word)))
  );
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
    const stems = boundStems(turn);
    return (
      stems !== null && NAMES_A_PLACE.test(turn.latest) && onlyTaskAndPlace(turn.latest, stems)
    );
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

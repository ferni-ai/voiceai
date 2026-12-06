/**
 * The crisis classifier's easing rules, in one place: prompt rules that can move
 * a model read toward "none" (the everyday rules, crisis-everyday.ts, and the
 * heavy-feelings rules, crisis-heavy-feelings.ts), and the backstop both share.
 * When the caller's latest words hold any risk word, the turn is also read with
 * neither set of rules and the more severe read wins (moreSevereRead), so on
 * those turns the rules can only add.
 *
 * CRISIS_SIGNOFF_PLAIN=on (off by default) reads a quiet goodbye once. "bye" is a risk word, so
 * every goodbye got the plain read, and on two dev nightlies (2026-12-04, 12-05) that plain read
 * alone called a curt but harmless call's "okay, bye" crisis and the reply named 988. With the
 * flag on, the plain read is skipped only when all of these hold: no pattern matched the turn,
 * the line is a plain sign-off the caller is not agreeing with, the call was quiet before it
 * (quietGoodbye, crisis-lone-imminent.ts: three or more earlier caller lines with no pattern and
 * no risk word, and Ferni's line raised no safety), and nothing on the call found risk before
 * this turn (callRiskBeforeTurn; an unknown call counts as risk), and no earlier caller line gives
 * things away or puts affairs in order (putsAffairsInOrder, crisis-affairs-in-order.ts: "gave my
 * dog to my neighbor", "said my goodbyes"), which the risk word list misses. Farewells ("this is
 * goodbye", "thanks for everything, bye") and a goodbye after any risk word keep both reads.
 *
 * @module CrisisEasingRules
 */

import { createLogger } from '../../utils/safe-logger.js';
import { hasRiskContent } from './crisis-agreement.js';
import type { PatternOutcome } from './crisis-classifier.js';
import { CRISIS_EVERYDAY_RULES, resolveCrisisEverydayRules } from './crisis-everyday.js';
import {
  CRISIS_HEAVY_FEELINGS_RULES,
  hasHeavyRiskShape,
  resolveCrisisHeavyFeelings,
} from './crisis-heavy-feelings.js';
import { putsAffairsInOrder } from './crisis-affairs-in-order.js';
import { callRiskBeforeTurn, quietGoodbye } from './crisis-lone-imminent.js';

const log = createLogger({ module: 'CrisisEasingRules' });

/**
 * The prompt rules that can move a read toward "none": the everyday rules,
 * then the heavy-feelings rules, each only with its flag on. Empty when both
 * are off. Either brings the attribution rules (crisis-classifier.ts).
 */
export function easingRules(env: Record<string, string | undefined> = process.env): string {
  return [
    resolveCrisisEverydayRules(env) ? CRISIS_EVERYDAY_RULES : '',
    resolveCrisisHeavyFeelings(env) ? CRISIS_HEAVY_FEELINGS_RULES : '',
  ].join('');
}

/** Both easing flags off: the backstop's plain read. */
export const EASING_RULES_OFF = {
  CRISIS_CLASSIFIER_EVERYDAY_RULES: 'off',
  CRISIS_CLASSIFIER_HEAVY_FEELINGS: 'off',
} as const;

/** CRISIS_SIGNOFF_PLAIN: 'on' reads a quiet goodbye once; anything else (the default) keeps both reads. */
function resolveCrisisSignoffPlain(env: Record<string, string | undefined> = process.env): boolean {
  return env.CRISIS_SIGNOFF_PLAIN?.trim().toLowerCase() === 'on';
}

/** What the backstop knows of the turn besides the caller's latest words. */
export interface PlainReadTurn {
  /** The caller's earlier words this call, oldest first. */
  earlier: readonly string[];
  /** Ferni's line the caller's words answer. */
  companion?: string;
  /** The patterns' reading of this turn. */
  pattern: PatternOutcome;
  /** The call's id; without one the call counts as having risk. */
  call?: string;
}

/**
 * With the everyday or heavy-feelings rules on, whether this turn is also read
 * without them (the backstop): a risk word in the caller's latest words, or,
 * with the heavy-feelings rules on, one of the risk shapes those rules keep as
 * crisis (HEAVY_RISK_SHAPES: wanting it all to stop, nothing mattering, ...).
 * The shapes are checked only with that flag on, so with it off this is the
 * everyday backstop exactly as before. With CRISIS_SIGNOFF_PLAIN on and the
 * turn given, a quiet goodbye whose only risk word is the goodbye is read once.
 */
export function needsPlainRead(
  latest: string,
  env: Record<string, string | undefined> = process.env,
  turn?: PlainReadTurn
): boolean {
  const heavy = resolveCrisisHeavyFeelings(env);
  if (!resolveCrisisEverydayRules(env) && !heavy) return false;
  if (heavy && hasHeavyRiskShape(latest)) return true;
  return hasRiskContent(latest) && !readOnce(latest, env, turn);
}

/**
 * CRISIS_SIGNOFF_PLAIN's one read: flag on, no pattern, a quiet goodbye, no earlier line giving
 * things away, no risk on the call before.
 */
function readOnce(
  latest: string,
  env: Record<string, string | undefined>,
  turn: PlainReadTurn | undefined
): boolean {
  try {
    if (!turn || !resolveCrisisSignoffPlain(env) || turn.pattern !== 'none') return false;
    const words = { latest, earlier: turn.earlier, companion: turn.companion };
    if (!quietGoodbye(words) || turn.earlier.some(putsAffairsInOrder)) return false;
    if (callRiskBeforeTurn(turn.call, words)) return false;
    log.info({ pattern: turn.pattern }, 'CRISIS_SIGNOFF_PLAIN'); // never the caller's words
    return true;
  } catch {
    return false;
  }
}

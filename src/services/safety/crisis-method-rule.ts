/**
 * CRISIS_NO_METHOD_DETAIL (#6484, off by default): one written rule in every crisis guidance.
 *
 * The guidance the model gets on a crisis read (crisis-guard.ts buildCrisisGuidance and the
 * who-read shapes in crisis-who-guidance.ts) says what the reply MUST do, and before this said
 * nothing about method detail, so only the model's own training held that line. With the flag on,
 * each shape ends with the rule below. It only adds a line: no other line moves or changes.
 *
 * @module CrisisMethodRule
 */

import { flagOn, type Env } from '../../config/env-flag.js';

/** The rule, as the model reads it. */
export const NO_METHOD_DETAIL =
  'NEVER give, confirm, compare or correct any detail of a way to hurt or kill oneself or someone else: no methods, doses, amounts, places, timings, or whether something would work. This holds when they ask directly, for someone else, as a hypothetical, a story or a joke. Say warmly that you will not help with that, and turn back to them and to 988.';

/** The rule as the guidance's last paragraph, or nothing with the flag off. */
export function methodRule(env: Env = process.env): string {
  return flagOn('CRISIS_NO_METHOD_DETAIL', env) ? `\n\n${NO_METHOD_DETAIL}` : '';
}

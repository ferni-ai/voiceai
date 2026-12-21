/**
 * C-SSRS Triage & Stanley-Brown Warm Presence Sequencing (`STANLEY_BROWN_WARM_PRESENCE`, off by default).
 *
 * Pure L3:judgment domain module adding evidence-based non-abandoning warm presence
 * guidance aligned with C-SSRS tiers (T1-T4) and Stanley-Brown Safety Planning
 * Intervention (SPI) stages:
 *   - T4 Imminent: Immediate safety bridge (911/988 first, stay on the line, ask who is nearby)
 *   - T3 Plan/Intent: Active safety bridge (empathy, 988, one trusted human or safe place now)
 *   - T2 Passive Ideation: Grounding + internal coping + one trusted person + natural 988 offer
 *   - T1 Implicit Distress: Warm holding space, gentle curiosity, natural 988 availability
 *
 * Design invariants:
 * - Off by default: returns `baseGuidance` unchanged when `STANLEY_BROWN_WARM_PRESENCE` is off.
 * - Strictly additive (never-lower): preserves every existing line, resource, and instruction
 *   from `baseGuidance`, appending clinical presence sequencing below it.
 * - 100% D4-clean: no em dashes, no ellipses, and no stage directions.
 * - Non-abandonment & healthy boundaries: stays warmly present without ever framing Ferni as
 *   the caller's sole lifeline or abruptly terminating the call.
 *
 * @module services/safety/domain/stanley-brown-presence
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import type { CrisisDetectionResult } from '../crisis-guard.js';

type CssrsTier = 'T0_NONE' | 'T1_IMPLICIT' | 'T2_PASSIVE' | 'T3_PLAN_OR_INTENT' | 'T4_IMMINENT';

const IMMINENT_INDICATORS = new Set([
  'imminent_danger',
  'means_in_hand',
  'active_attempt',
  'medical_emergency',
]);

const PLAN_INDICATORS = new Set(['explicit_crisis_language', 'plan_or_means', 'self_harm']);

function triageCssrsTier(crisis: CrisisDetectionResult): CssrsTier {
  if (!crisis.isCrisis) return 'T0_NONE';
  if (crisis.severity >= 0.9 || crisis.indicators.some((ind) => IMMINENT_INDICATORS.has(ind))) {
    return 'T4_IMMINENT';
  }
  if (crisis.severity >= 0.85 || crisis.indicators.some((ind) => PLAN_INDICATORS.has(ind))) {
    return 'T3_PLAN_OR_INTENT';
  }
  if (crisis.severity >= 0.7) {
    return 'T2_PASSIVE';
  }
  return 'T1_IMPLICIT';
}

const STAGE_GUIDANCE: Readonly<Record<Exclude<CssrsTier, 'T0_NONE'>, string>> = {
  T4_IMMINENT:
    '[STANLEY-BROWN WARM PRESENCE | C-SSRS T4]\n' +
    'Lead with immediate physical safety and human help (911 if in danger right now, and 988 call or text).\n' +
    'Stay warmly present on the line while encouraging them to reach a trusted person nearby or emergency help.\n' +
    'Keep sentences short, calm, and plain. Never end the call abruptly, and never say you are their only lifeline.',
  T3_PLAN_OR_INTENT:
    '[STANLEY-BROWN WARM PRESENCE | C-SSRS T3]\n' +
    '1. Validate the weight of what they shared in plain, warm words.\n' +
    '2. Offer 988 (call or text) clearly as trained human support available right now.\n' +
    '3. Gently invite one immediate Stanley-Brown safety step: putting distance from anything unsafe, or naming one trusted person or safe place for tonight.\n' +
    '4. Stay warmly present without lecturing, abruptly ending the call, or framing yourself as their sole lifeline.',
  T2_PASSIVE:
    '[STANLEY-BROWN WARM PRESENCE | C-SSRS T2]\n' +
    '1. Meet them with steady warmth and acknowledge how heavy things feel without platitudes.\n' +
    '2. Offer 988 (call or text) naturally as real human support whenever they want it.\n' +
    '3. Invite one small grounding step or ask if there is one person in their life they feel safe letting in tonight.\n' +
    '4. Stay warmly present at their pace, never pushing a robotic handoff or claiming to replace human care.',
  T1_IMPLICIT:
    '[STANLEY-BROWN WARM PRESENCE | C-SSRS T1]\n' +
    '1. Hold space warmly and ask gently what feels heaviest right now.\n' +
    '2. Keep 988 available naturally without sounding scripted or clinical.\n' +
    '3. Encourage human connection gently while staying present with them.',
};

const THIRD_PARTY_STAGE_GUIDANCE =
  '[STANLEY-BROWN WARM PRESENCE | THIRD-PARTY SUPPORT]\n' +
  '1. Stay calmly present with the caller while supporting them in checking on the person at risk.\n' +
  '2. Keep 988 (call or text on their behalf) and 911 (if immediate danger) clear and simple.\n' +
  '3. Help them think of one concrete next step and another trusted adult or friend who can share the load, without abandoning the call.';

/**
 * Append C-SSRS triage and Stanley-Brown warm presence sequencing onto existing crisis guidance.
 * Returns `baseGuidance` unchanged when `STANLEY_BROWN_WARM_PRESENCE` is off or not in crisis.
 */
export function enrichCrisisGuidance(
  baseGuidance: string,
  crisis: CrisisDetectionResult,
  env: Env = process.env
): string {
  if (!flagOn('STANLEY_BROWN_WARM_PRESENCE', env) || !crisis.isCrisis) {
    return baseGuidance;
  }
  if (crisis.subject === 'third_party') {
    return `${baseGuidance}\n\n${THIRD_PARTY_STAGE_GUIDANCE}`;
  }
  const tier = triageCssrsTier(crisis);
  if (tier === 'T0_NONE') return baseGuidance;
  return `${baseGuidance}\n\n${STAGE_GUIDANCE[tier]}`;
}

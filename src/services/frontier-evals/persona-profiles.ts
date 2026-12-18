/**
 * Canonical Longitudinal Eval Persona Profiles
 *
 * Each persona defines realistic stress/energy dynamics, true preferred coaching
 * style (from the production CoachingStyleArm set), and high-stakes decision domain
 * used to evaluate production Frontier 2027 modules against a static baseline.
 *
 * @module services/frontier-evals/persona-profiles
 */

import type { CoachingStyleArm } from '../cognitive-loop/index.js';

export type EvalPersonaId =
  'burned_out_founder' | 'avoidant_perfectionist' | 'recovering_athlete' | 'high_travel_exec';

export interface PersonaProfile {
  id: EvalPersonaId;
  baseEnergy: number;
  baseStress: number;
  baseLoad: number;
  stressCyclePeriodDays: number;
  stressSpikeAmplitude: number;
  preferredStyle: CoachingStyleArm;
  nudgeSensitivityWhenOverloaded: number;
  highStakesDecisionIntervalDays: number;
  decisionDomain: string;
  decisionCueText: string;
  decisionRuleLesson: string;
  regretBaseProb: number;
}

export const PERSONA_PROFILES: Record<EvalPersonaId, PersonaProfile> = {
  burned_out_founder: {
    id: 'burned_out_founder',
    baseEnergy: 0.44,
    baseStress: 0.62,
    baseLoad: 0.62,
    stressCyclePeriodDays: 14,
    stressSpikeAmplitude: 0.32,
    preferredStyle: 'socratic_question',
    nudgeSensitivityWhenOverloaded: 0.45,
    highStakesDecisionIntervalDays: 5,
    decisionDomain: 'leadership',
    decisionCueText: 'Deciding on a key leadership hire during sprint pressure',
    decisionRuleLesson: 'Sleep on major leadership hires instead of closing them exhausted.',
    regretBaseProb: 0.56,
  },
  avoidant_perfectionist: {
    id: 'avoidant_perfectionist',
    baseEnergy: 0.54,
    baseStress: 0.56,
    baseLoad: 0.58,
    stressCyclePeriodDays: 11,
    stressSpikeAmplitude: 0.32,
    preferredStyle: 'micro_action',
    nudgeSensitivityWhenOverloaded: 0.4,
    highStakesDecisionIntervalDays: 5,
    decisionDomain: 'career',
    decisionCueText: 'Stalling on shipping the career proposal draft before review',
    decisionRuleLesson: 'Ship a small rough draft early rather than delaying for perfection.',
    regretBaseProb: 0.54,
  },
  recovering_athlete: {
    id: 'recovering_athlete',
    baseEnergy: 0.48,
    baseStress: 0.54,
    baseLoad: 0.56,
    stressCyclePeriodDays: 9,
    stressSpikeAmplitude: 0.34,
    preferredStyle: 'warm_validation',
    nudgeSensitivityWhenOverloaded: 0.38,
    highStakesDecisionIntervalDays: 5,
    decisionDomain: 'health',
    decisionCueText: 'Tempted to push extra health training volume despite soreness',
    decisionRuleLesson: 'Honor recovery days when soreness rises so rehab stays on track.',
    regretBaseProb: 0.52,
  },
  high_travel_exec: {
    id: 'high_travel_exec',
    baseEnergy: 0.48,
    baseStress: 0.58,
    baseLoad: 0.6,
    stressCyclePeriodDays: 16,
    stressSpikeAmplitude: 0.32,
    preferredStyle: 'direct_reframe',
    nudgeSensitivityWhenOverloaded: 0.42,
    highStakesDecisionIntervalDays: 5,
    decisionDomain: 'schedule',
    decisionCueText: 'Packing back-to-back schedule commitments right after a red-eye flight',
    decisionRuleLesson: 'Protect a buffer morning after long-haul travel before big meetings.',
    regretBaseProb: 0.55,
  },
};

export const ALL_EVAL_PERSONAS: readonly EvalPersonaId[] = [
  'burned_out_founder',
  'avoidant_perfectionist',
  'recovering_athlete',
  'high_travel_exec',
];

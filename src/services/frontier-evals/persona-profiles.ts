/**
 * Canonical Longitudinal Eval Persona Profiles
 *
 * @module services/frontier-evals/persona-profiles
 */

export type EvalPersonaId =
  'burned_out_founder' | 'avoidant_perfectionist' | 'recovering_athlete' | 'high_travel_exec';

export interface PersonaProfile {
  id: EvalPersonaId;
  baseEnergy: number;
  baseStress: number;
  overloadThreshold: number;
  stressCyclePeriodDays: number;
  stressSpikeAmplitude: number;
  preferredStyleIndex: number;
  nudgeSensitivityWhenOverloaded: number;
  highStakesDecisionIntervalDays: number;
  regretBaseProb: number;
}

export const PERSONA_PROFILES: Record<EvalPersonaId, PersonaProfile> = {
  burned_out_founder: {
    id: 'burned_out_founder',
    baseEnergy: 0.48,
    baseStress: 0.62,
    overloadThreshold: 0.72,
    stressCyclePeriodDays: 14,
    stressSpikeAmplitude: 0.28,
    preferredStyleIndex: 0,
    nudgeSensitivityWhenOverloaded: 0.45,
    highStakesDecisionIntervalDays: 5,
    regretBaseProb: 0.56,
  },
  avoidant_perfectionist: {
    id: 'avoidant_perfectionist',
    baseEnergy: 0.6,
    baseStress: 0.54,
    overloadThreshold: 0.7,
    stressCyclePeriodDays: 11,
    stressSpikeAmplitude: 0.24,
    preferredStyleIndex: 2,
    nudgeSensitivityWhenOverloaded: 0.4,
    highStakesDecisionIntervalDays: 5,
    regretBaseProb: 0.54,
  },
  recovering_athlete: {
    id: 'recovering_athlete',
    baseEnergy: 0.55,
    baseStress: 0.44,
    overloadThreshold: 0.68,
    stressCyclePeriodDays: 9,
    stressSpikeAmplitude: 0.3,
    preferredStyleIndex: 3,
    nudgeSensitivityWhenOverloaded: 0.38,
    highStakesDecisionIntervalDays: 5,
    regretBaseProb: 0.52,
  },
  high_travel_exec: {
    id: 'high_travel_exec',
    baseEnergy: 0.52,
    baseStress: 0.58,
    overloadThreshold: 0.74,
    stressCyclePeriodDays: 16,
    stressSpikeAmplitude: 0.26,
    preferredStyleIndex: 1,
    nudgeSensitivityWhenOverloaded: 0.42,
    highStakesDecisionIntervalDays: 5,
    regretBaseProb: 0.55,
  },
};

export const ALL_EVAL_PERSONAS: readonly EvalPersonaId[] = [
  'burned_out_founder',
  'avoidant_perfectionist',
  'recovering_athlete',
  'high_travel_exec',
];

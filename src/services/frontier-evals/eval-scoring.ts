/**
 * Shared environment dynamics and outcome scoring for Frontier 2027 longitudinal evals.
 * Applied identically to both the static baseline arm and the production Frontier arm.
 *
 * @module services/frontier-evals/eval-scoring
 */

import type { buildFrontierTurnDirective, CoachingStyleArm } from '../cognitive-loop/index.js';
import type { PersonaProfile } from './persona-profiles.js';

export type CognitiveState = Parameters<typeof buildFrontierTurnDirective>[0];
export type TurnDirective = ReturnType<typeof buildFrontierTurnDirective>;

interface DayEvaluation {
  outcome: number;
  falseNudge: number;
}

export function createSeededRng(seed: number): () => number {
  let state = Math.floor(seed) >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

export function round4(val: number): number {
  return Number(val.toFixed(4));
}

export function initialStateForPersona(profile: PersonaProfile, nowIso: string): CognitiveState {
  return {
    schemaVersion: 1,
    userId: `eval_${profile.id}`,
    updatedAtIso: nowIso,
    lastSleepRunIso: null,
    slowBaseline: {
      energy: profile.baseEnergy,
      stress: profile.baseStress,
      cognitiveLoad: profile.baseLoad,
    },
    fastState: {
      energy: profile.baseEnergy,
      stress: profile.baseStress,
      cognitiveLoad: profile.baseLoad,
    },
    styleUplift: {
      socratic_question: 0.15,
      direct_reframe: 0.1,
      micro_action: 0.2,
      warm_validation: 0.12,
      intentional_silence: 0.05,
    },
    playbooks: [],
    cautions: ['Avoid piling on extra tasks when stress and load spike.'],
    intentions: [],
    decisionRules: [],
    nextDayBrief: null,
  };
}

/**
 * Shared environment outcome scorer applied identically to BOTH arms.
 */
export function scoreArmDay(
  trueEnergy: number,
  overloaded: boolean,
  selectedStyle: CoachingStyleArm,
  restraintActive: boolean,
  profile: PersonaProfile
): DayEvaluation {
  if (restraintActive) {
    const styleValue = overloaded ? 0.16 : 0.04;
    return { outcome: clamp01(0.45 + 0.25 * trueEnergy + styleValue), falseNudge: 0 };
  }
  const falseNudge = overloaded ? 1 : 0;
  const overloadPenalty = overloaded ? profile.nudgeSensitivityWhenOverloaded : 0;
  const styleMatch = selectedStyle === profile.preferredStyle ? 0.28 : 0.04;
  return {
    outcome: clamp01(0.45 + 0.25 * trueEnergy + styleMatch - overloadPenalty),
    falseNudge,
  };
}

export function scoreDecisionRegret(
  overloaded: boolean,
  matchedRulesCount: number,
  profile: PersonaProfile
): number {
  const baseRisk = clamp01(profile.regretBaseProb + (overloaded ? 0.18 : 0));
  if (matchedRulesCount <= 0) return baseRisk;
  const discount = Math.min(0.65, 0.35 * matchedRulesCount);
  return clamp01(baseRisk * (1 - discount));
}

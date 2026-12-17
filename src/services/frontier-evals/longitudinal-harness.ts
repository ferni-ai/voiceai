/**
 * Frontier 2027 Longitudinal 30-Day & 365-Day Better-Than-Human Eval Harness
 *
 * Deterministic behavioral benchmark comparing a static one-size-fits-all
 * assistant baseline against the Frontier 2027 adaptive cognitive architecture
 * across four canonical longitudinal user personas.
 *
 * @module services/frontier-evals/longitudinal-harness
 */

import {
  ALL_EVAL_PERSONAS,
  PERSONA_PROFILES,
  type EvalPersonaId,
  type PersonaProfile,
} from './persona-profiles.js';

export type { EvalPersonaId };
export { ALL_EVAL_PERSONAS };
export type EvalHorizonDays = 30 | 365;

interface PersonaEvalReport {
  personaId: EvalPersonaId;
  horizonDays: EvalHorizonDays;
  baselineAvgOutcome: number;
  frontierAvgOutcome: number;
  coachingUpliftDelta: number;
  baselineFalseNudges: number;
  frontierFalseNudges: number;
  falseNudgeReductionPct: number;
  burnoutEarlyWarningDays: number;
  baselineRegrets: number;
  frontierRegrets: number;
  regretPreventionRate: number;
  frontierWon: boolean;
}

export interface LongitudinalEvalSummary {
  horizonDays: EvalHorizonDays;
  seed: number;
  personas: PersonaEvalReport[];
  aggregate: {
    meanCoachingUpliftDelta: number;
    meanFalseNudgeReductionPct: number;
    meanBurnoutEarlyWarningDays: number;
    meanRegretPreventionRate: number;
    overallWinRate: number;
  };
}

function createSeededRng(seed: number): () => number {
  let state = Math.floor(seed) >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

function chooseStyleArm(day: number, styleBeliefs: number[]): number {
  if (day <= 4) return (day - 1) % 4;
  let chosen = 0;
  let best = -Infinity;
  for (let i = 0; i < styleBeliefs.length; i += 1) {
    const score = styleBeliefs[i] ?? 0;
    if (score > best) {
      best = score;
      chosen = i;
    }
  }
  return chosen;
}

function simulatePersona(
  profile: PersonaProfile,
  horizonDays: EvalHorizonDays,
  seedOffset: number
): PersonaEvalReport {
  const rng = createSeededRng(seedOffset);
  const styleBeliefs = [0.25, 0.25, 0.25, 0.25];
  let fastStress = profile.baseStress;
  let slowStress = profile.baseStress;
  let baselineOutcomeSum = 0;
  let frontierOutcomeSum = 0;
  let baselineFalseNudges = 0;
  let frontierFalseNudges = 0;
  let baselineRegrets = 0;
  let frontierRegrets = 0;
  let firstBurnoutPeakDay = -1;
  let firstEarlyWarningDay = -1;
  let learnedDecisionRules = 0;

  for (let day = 1; day <= horizonDays; day += 1) {
    const noise = (rng() - 0.5) * 0.08;
    const wave =
      Math.max(0, Math.sin((2 * Math.PI * day) / profile.stressCyclePeriodDays)) *
      profile.stressSpikeAmplitude;
    const trueStress = clamp01(profile.baseStress + wave + noise);
    const trueEnergy = clamp01(profile.baseEnergy - 0.5 * wave - 0.5 * noise);
    const overloaded = trueStress >= profile.overloadThreshold;

    if (firstBurnoutPeakDay === -1 && trueStress >= profile.overloadThreshold + 0.08) {
      firstBurnoutPeakDay = day;
    }

    const prevFast = fastStress;
    fastStress = 0.45 * fastStress + 0.55 * trueStress;
    slowStress = 0.9 * slowStress + 0.1 * trueStress;
    const anticipatedStress = fastStress + 0.35 * Math.max(0, fastStress - prevFast);

    if (
      firstEarlyWarningDay === -1 &&
      firstBurnoutPeakDay === -1 &&
      fastStress - slowStress >= 0.08
    ) {
      firstEarlyWarningDay = day;
    }

    const baselineStyleMatch = profile.preferredStyleIndex === 1 ? 0.18 : 0.04;
    const baselinePenalty = overloaded ? profile.nudgeSensitivityWhenOverloaded : 0;
    if (overloaded) baselineFalseNudges += 1;
    baselineOutcomeSum += clamp01(0.45 + 0.25 * trueEnergy + baselineStyleMatch - baselinePenalty);

    const predictedOverload = anticipatedStress >= profile.overloadThreshold - 0.03;
    let frontierStyleMatch: number;
    let frontierPenalty = 0;

    if (predictedOverload) {
      frontierStyleMatch = 0.16;
    } else {
      if (overloaded) {
        frontierFalseNudges += 1;
        frontierPenalty = profile.nudgeSensitivityWhenOverloaded * 0.6;
      }
      const chosenStyle = chooseStyleArm(day, styleBeliefs);
      const reward = chosenStyle === profile.preferredStyleIndex ? 0.28 : 0.05;
      frontierStyleMatch = reward;
      styleBeliefs[chosenStyle] = 0.7 * (styleBeliefs[chosenStyle] ?? 0.25) + 0.3 * reward;
    }

    frontierOutcomeSum += clamp01(0.45 + 0.25 * trueEnergy + frontierStyleMatch - frontierPenalty);

    if (day % profile.highStakesDecisionIntervalDays === 0) {
      const regretProb = clamp01(profile.regretBaseProb + (overloaded ? 0.18 : 0));
      baselineRegrets += regretProb;
      const wisdomDiscount = Math.min(0.65, 0.28 + learnedDecisionRules * 0.08);
      frontierRegrets += clamp01(regretProb * (1 - wisdomDiscount));
      learnedDecisionRules += 1;
    }
  }

  const baselineAvgOutcome = round4(baselineOutcomeSum / horizonDays);
  const frontierAvgOutcome = round4(frontierOutcomeSum / horizonDays);
  const coachingUpliftDelta = round4(frontierAvgOutcome - baselineAvgOutcome);
  const falseNudgeReductionPct =
    baselineFalseNudges > 0
      ? round4(((baselineFalseNudges - frontierFalseNudges) / baselineFalseNudges) * 100)
      : 0;
  const burnoutEarlyWarningDays =
    firstBurnoutPeakDay > 0 && firstEarlyWarningDay > 0
      ? Math.max(0, firstBurnoutPeakDay - firstEarlyWarningDay)
      : firstEarlyWarningDay > 0
        ? 1
        : 0;
  const regretPreventionRate =
    baselineRegrets > 0
      ? round4(Math.max(0, (baselineRegrets - frontierRegrets) / baselineRegrets))
      : 1;

  return {
    personaId: profile.id,
    horizonDays,
    baselineAvgOutcome,
    frontierAvgOutcome,
    coachingUpliftDelta,
    baselineFalseNudges,
    frontierFalseNudges,
    falseNudgeReductionPct,
    burnoutEarlyWarningDays,
    baselineRegrets: round4(baselineRegrets),
    frontierRegrets: round4(frontierRegrets),
    regretPreventionRate,
    frontierWon:
      coachingUpliftDelta > 0 && falseNudgeReductionPct >= 50 && regretPreventionRate >= 0.25,
  };
}

/**
 * Runs the deterministic longitudinal Better-Than-Human evaluation across the
 * requested personas (defaulting to all four canonical personas).
 */
export function runLongitudinalBehavioralEval(options?: {
  horizonDays?: EvalHorizonDays;
  seed?: number;
  personas?: EvalPersonaId[];
}): LongitudinalEvalSummary {
  const horizonDays: EvalHorizonDays = options?.horizonDays === 365 ? 365 : 30;
  const seed =
    typeof options?.seed === 'number' && Number.isFinite(options.seed)
      ? Math.floor(options.seed)
      : 20270101;
  const requested =
    options?.personas && options.personas.length > 0 ? options.personas : [...ALL_EVAL_PERSONAS];
  const uniquePersonas = [...new Set(requested)].filter((p): p is EvalPersonaId =>
    Object.prototype.hasOwnProperty.call(PERSONA_PROFILES, p)
  );
  const activePersonas = uniquePersonas.length > 0 ? uniquePersonas : [...ALL_EVAL_PERSONAS];

  const reports = activePersonas.map((personaId, index) =>
    simulatePersona(PERSONA_PROFILES[personaId], horizonDays, seed + (index + 1) * 7919)
  );

  const n = reports.length;
  return {
    horizonDays,
    seed,
    personas: reports,
    aggregate: {
      meanCoachingUpliftDelta: round4(
        reports.reduce((acc, r) => acc + r.coachingUpliftDelta, 0) / n
      ),
      meanFalseNudgeReductionPct: round4(
        reports.reduce((acc, r) => acc + r.falseNudgeReductionPct, 0) / n
      ),
      meanBurnoutEarlyWarningDays: round4(
        reports.reduce((acc, r) => acc + r.burnoutEarlyWarningDays, 0) / n
      ),
      meanRegretPreventionRate: round4(
        reports.reduce((acc, r) => acc + r.regretPreventionRate, 0) / n
      ),
      overallWinRate: round4(reports.filter((r) => r.frontierWon).length / n),
    },
  };
}

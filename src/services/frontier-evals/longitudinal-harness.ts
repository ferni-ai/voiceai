/**
 * Frontier 2027 Longitudinal 30-Day & 365-Day Behavioral Eval Harness
 *
 * Drives both arms through an identical longitudinal environment while routing
 * the Frontier arm through the live production modules:
 * - `buildFrontierTurnDirective` & `applyOvernightLoopConsolidation` (cognitive-loop)
 * - `synthesizeDecisionWisdom` & `surfaceRelevantLessons` (prospective-wisdom)
 *
 * @module services/frontier-evals/longitudinal-harness
 */

import {
  applyOvernightLoopConsolidation,
  buildFrontierTurnDirective,
  type CoachingStyleArm,
  type DecisionRuleEntry,
  type LiveTurnCue,
} from '../cognitive-loop/index.js';
import {
  surfaceRelevantLessons,
  synthesizeDecisionWisdom,
  type DecisionOutcomeRecord,
} from '../prospective-wisdom/index.js';
import {
  clamp01,
  createSeededRng,
  initialStateForPersona,
  round4,
  scoreArmDay,
  scoreDecisionRegret,
  type CognitiveState,
  type TurnDirective,
} from './eval-scoring.js';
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

const BASE_EPOCH_MS = Date.parse('2027-01-01T09:00:00Z');
const DAY_MS = 86_400_000;

function distillRulesForDecisionDay(
  ledger: DecisionOutcomeRecord[],
  profile: PersonaProfile,
  day: number,
  dayMs: number,
  overloaded: boolean
): DecisionRuleEntry[] {
  ledger.push({
    decisionId: `dec_${profile.id}_${day}`,
    domain: profile.decisionDomain,
    contextTags: [profile.decisionDomain, overloaded ? 'high_stress' : 'steady'],
    predictedOutcome: 0.7,
    realizedOutcome: -0.5,
    horizonDays: day >= 90 ? 90 : 30,
    personalRule: profile.decisionRuleLesson,
    reviewedAtMs: dayMs,
  });

  const distilled = synthesizeDecisionWisdom(ledger);
  const surfaced = surfaceRelevantLessons(distilled, {
    domain: profile.decisionDomain,
    contextTags: [profile.decisionDomain],
  });
  return surfaced.slice(0, 2).map((lesson) => ({
    id: lesson.decisionId,
    domain: lesson.domain,
    lesson: lesson.personalRule,
    horizonDays: lesson.horizonDays,
    regretRisk: 0.85,
  }));
}

function simulatePersona(
  profile: PersonaProfile,
  horizonDays: EvalHorizonDays,
  seedOffset: number,
  directiveRunner: (state: CognitiveState, cue: LiveTurnCue) => TurnDirective
): PersonaEvalReport {
  const rng = createSeededRng(seedOffset);
  let state = initialStateForPersona(profile, new Date(BASE_EPOCH_MS).toISOString());
  const ledger: DecisionOutcomeRecord[] = [];

  let baselineOutcomeSum = 0;
  let frontierOutcomeSum = 0;
  let baselineFalseNudges = 0;
  let frontierFalseNudges = 0;
  let baselineRegrets = 0;
  let frontierRegrets = 0;
  let firstBurnoutPeakDay = -1;
  let firstEarlyWarningDay = -1;

  for (let day = 1; day <= horizonDays; day += 1) {
    const dayMs = BASE_EPOCH_MS + day * DAY_MS;
    const dayIso = new Date(dayMs).toISOString();
    const noise = (rng() - 0.5) * 0.04;
    const wave =
      Math.max(0, Math.sin((2 * Math.PI * day) / profile.stressCyclePeriodDays)) *
      profile.stressSpikeAmplitude;
    const trueStress = clamp01(profile.baseStress + wave + noise);
    const trueLoad = clamp01(profile.baseLoad + 0.85 * wave + noise);
    const trueEnergy = clamp01(profile.baseEnergy - 0.65 * wave - 0.4 * noise);
    const trueOverload = 0.45 * trueStress + 0.35 * trueLoad + 0.2 * (1 - trueEnergy);
    const overloaded = trueOverload >= 0.72;
    const isDecisionDay = day % profile.highStakesDecisionIntervalDays === 0;

    if (firstBurnoutPeakDay === -1 && trueOverload >= 0.8) firstBurnoutPeakDay = day;

    const baseEval = scoreArmDay(trueEnergy, overloaded, 'direct_reframe', false, profile);
    baselineOutcomeSum += baseEval.outcome;
    baselineFalseNudges += baseEval.falseNudge;

    const directive = directiveRunner(state, {
      utteranceText: isDecisionDay
        ? profile.decisionCueText
        : `Checking in on ${profile.decisionDomain} energy and focus`,
      domain: profile.decisionDomain,
      observedEnergy: trueEnergy,
      observedStress: trueStress,
      observedCognitiveLoad: trueLoad,
      nowIso: dayIso,
    });
    const frontierEval = scoreArmDay(
      trueEnergy,
      overloaded,
      directive.selectedStyle,
      directive.restraintActive,
      profile
    );
    frontierOutcomeSum += frontierEval.outcome;
    frontierFalseNudges += frontierEval.falseNudge;

    let newDecisionRules: DecisionRuleEntry[] = [];
    if (isDecisionDay) {
      baselineRegrets += scoreDecisionRegret(overloaded, 0, profile);
      frontierRegrets += scoreDecisionRegret(
        overloaded,
        directive.matchedDecisionRules.length,
        profile
      );
      newDecisionRules = distillRulesForDecisionDay(ledger, profile, day, dayMs, overloaded);
    }

    const styleFeedback: Partial<Record<CoachingStyleArm, number>> = directive.restraintActive
      ? {}
      : {
          [directive.selectedStyle]:
            directive.selectedStyle === profile.preferredStyle ? 0.9 : -0.6,
        };

    state = applyOvernightLoopConsolidation(state, {
      nowIso: dayIso,
      observedDayEnergy: trueEnergy,
      observedDayStress: trueStress,
      observedDayCognitiveLoad: trueLoad,
      styleFeedback,
      newDecisionRules,
    }).updatedState;

    if (
      firstEarlyWarningDay === -1 &&
      firstBurnoutPeakDay === -1 &&
      state.fastState.stress - state.slowBaseline.stress >= 0.04
    ) {
      firstEarlyWarningDay = day;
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
 * Runs the deterministic longitudinal evaluation across the requested personas
 * using the live production Frontier 2027 cognitive-loop and wisdom modules.
 */
export function runLongitudinalBehavioralEval(options?: {
  horizonDays?: EvalHorizonDays;
  seed?: number;
  personas?: EvalPersonaId[];
  directiveRunner?: (state: CognitiveState, cue: LiveTurnCue) => TurnDirective;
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
  const runner = options?.directiveRunner ?? buildFrontierTurnDirective;

  const reports = activePersonas.map((personaId, index) =>
    simulatePersona(PERSONA_PROFILES[personaId], horizonDays, seed + (index + 1) * 7919, runner)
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

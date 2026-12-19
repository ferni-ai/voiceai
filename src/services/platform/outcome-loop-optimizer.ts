/**
 * Closed-Loop Behavioral Outcome & Proactive Check-In Optimizer.
 *
 * Pure, deterministic outcome-to-intervention attribution engine that closes
 * the loop between proactive check-ins and real behavioral outcomes:
 * - Decays historical outcomes exponentially by recency.
 * - Scores candidate check-in arms via Beta-Bernoulli posterior mean + UCB bonus.
 * - Enforces user fatigue / consecutive-skip guardrails with automatic cadence backoff.
 */

export type OutcomeKind = 'completed' | 'partial' | 'skipped' | 'negative_fatigue';

export interface CheckinOutcomeRecord {
  readonly armId: string;
  readonly outcome: OutcomeKind;
  readonly observedAtMs: number;
}

export interface CheckinArmSpec {
  readonly armId: string;
  readonly channel: 'voice' | 'sms' | 'push' | 'email';
  readonly timeWindow: 'morning' | 'midday' | 'evening';
  readonly framingStyle: 'encouraging' | 'reflective' | 'action_microstep';
}

export interface OutcomeOptimizerPolicy {
  readonly nowMs: number;
  readonly halfLifeDays: number;
  readonly explorationWeight: number;
  readonly maxFatigueRate: number;
  readonly maxConsecutiveSkips: number;
  readonly baseCadenceHours: number;
  readonly maxCadenceHours: number;
}

interface ArmPosteriorScore {
  readonly armId: string;
  readonly effectiveTrials: number;
  readonly successRate: number;
  readonly fatigueRate: number;
  readonly ucbScore: number;
  readonly suppressedByFatigue: boolean;
}

export interface OutcomeOptimizationPlan {
  readonly recommendedArmId: string | null;
  readonly recommendedCadenceHours: number;
  readonly shouldPauseProactive: boolean;
  readonly consecutiveSkips: number;
  readonly overallFatigueRate: number;
  readonly armScores: readonly ArmPosteriorScore[];
  readonly reasoning: string;
}

const MS_PER_DAY = 86_400_000;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function outcomeReward(outcome: OutcomeKind): number {
  if (outcome === 'completed') return 1;
  if (outcome === 'partial') return 0.5;
  return 0;
}

function recencyWeight(nowMs: number, observedAtMs: number, halfLifeDays: number): number {
  const ageDays = Math.max(0, (nowMs - observedAtMs) / MS_PER_DAY);
  const safeHalfLife = Math.max(1, halfLifeDays);
  return Math.pow(0.5, ageDays / safeHalfLife);
}

function countTrailingSkips(outcomes: readonly CheckinOutcomeRecord[]): number {
  const newestFirst = [...outcomes].sort((a, b) => b.observedAtMs - a.observedAtMs);
  let skips = 0;
  for (const item of newestFirst) {
    if (item.outcome === 'skipped' || item.outcome === 'negative_fatigue') {
      skips++;
    } else {
      break;
    }
  }
  return skips;
}

function scoreArm(
  arm: CheckinArmSpec,
  outcomes: readonly CheckinOutcomeRecord[],
  totalEffectiveTrials: number,
  policy: OutcomeOptimizerPolicy
): ArmPosteriorScore {
  let effectiveTrials = 0;
  let weightedReward = 0;
  let weightedFatigue = 0;

  for (const rec of outcomes) {
    if (rec.armId !== arm.armId) continue;
    const w = recencyWeight(policy.nowMs, rec.observedAtMs, policy.halfLifeDays);
    effectiveTrials += w;
    weightedReward += w * outcomeReward(rec.outcome);
    if (rec.outcome === 'negative_fatigue') weightedFatigue += w;
  }

  // Beta(1, 1) uniform prior avoids cold-start collapse
  const successRate = (weightedReward + 1) / (effectiveTrials + 2);
  const fatigueRate = effectiveTrials > 0 ? weightedFatigue / effectiveTrials : 0;
  const bonus =
    policy.explorationWeight *
    Math.sqrt(Math.log(Math.max(2, totalEffectiveTrials + 2)) / (effectiveTrials + 1));
  const suppressedByFatigue = fatigueRate > policy.maxFatigueRate;
  const ucbScore = suppressedByFatigue ? -1 : successRate + bonus;

  return {
    armId: arm.armId,
    effectiveTrials: round4(effectiveTrials),
    successRate: round4(successRate),
    fatigueRate: round4(fatigueRate),
    ucbScore: round4(ucbScore),
    suppressedByFatigue,
  };
}

/**
 * Evaluates historical check-in outcomes and returns the optimal next check-in arm,
 * fatigue-adjusted cadence interval, and whether proactive outreach should pause.
 */
export function optimizeOutcomeCheckinPlan(
  arms: readonly CheckinArmSpec[],
  outcomes: readonly CheckinOutcomeRecord[],
  policy: OutcomeOptimizerPolicy
): OutcomeOptimizationPlan {
  if (arms.length === 0) {
    return {
      recommendedArmId: null,
      recommendedCadenceHours: policy.maxCadenceHours,
      shouldPauseProactive: true,
      consecutiveSkips: 0,
      overallFatigueRate: 0,
      armScores: [],
      reasoning: 'no_candidate_arms_configured',
    };
  }

  let totalTrials = 0;
  let totalFatigue = 0;
  for (const rec of outcomes) {
    const w = recencyWeight(policy.nowMs, rec.observedAtMs, policy.halfLifeDays);
    totalTrials += w;
    if (rec.outcome === 'negative_fatigue') totalFatigue += w;
  }

  const overallFatigueRate = totalTrials > 0 ? round4(totalFatigue / totalTrials) : 0;
  const consecutiveSkips = countTrailingSkips(outcomes);

  const armScores = arms
    .map((arm) => scoreArm(arm, outcomes, totalTrials, policy))
    .sort((a, b) => b.ucbScore - a.ucbScore || a.armId.localeCompare(b.armId));

  const eligible = armScores.filter((a) => !a.suppressedByFatigue);
  const shouldPause =
    eligible.length === 0 ||
    overallFatigueRate > policy.maxFatigueRate ||
    consecutiveSkips >= policy.maxConsecutiveSkips;

  const backoffMultiplier = Math.pow(2, Math.min(4, consecutiveSkips));
  const recommendedCadenceHours = Math.min(
    policy.maxCadenceHours,
    Math.round(policy.baseCadenceHours * backoffMultiplier)
  );

  if (shouldPause) {
    return {
      recommendedArmId: null,
      recommendedCadenceHours,
      shouldPauseProactive: true,
      consecutiveSkips,
      overallFatigueRate,
      armScores,
      reasoning:
        overallFatigueRate > policy.maxFatigueRate
          ? 'paused_due_to_fatigue_guardrail'
          : consecutiveSkips >= policy.maxConsecutiveSkips
            ? 'paused_due_to_consecutive_skips'
            : 'paused_all_arms_suppressed',
    };
  }

  return {
    recommendedArmId: eligible[0]?.armId ?? null,
    recommendedCadenceHours,
    shouldPauseProactive: false,
    consecutiveSkips,
    overallFatigueRate,
    armScores,
    reasoning: 'selected_highest_ucb_arm_within_guardrails',
  };
}

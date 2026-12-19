/**
 * Closed-Loop Behavioral Outcome & Proactive Check-In Scorer.
 *
 * Pure, deterministic scorer connecting proactive check-ins and memory-driven
 * nudges to real observed behavioral outcomes using:
 * 1. Wilson 95% lower-bound confidence intervals (prevents premature promotion
 *    on small samples)
 * 2. Net behavioral uplift vs baseline completion rate
 * 3. Fatigue / opt-out guardrail enforcement with automatic suppression
 * 4. Actionable policy decisions (`promote` | `hold` | `throttle` | `suppress`)
 *
 * @module services/platform/outcome-loop-scorer
 */

export interface OutcomeArmMetrics {
  readonly armId: string;
  readonly triggerType: 'checkin' | 'memory-nudge' | 'follow-through' | 'reminder';
  readonly deliveredCount: number;
  readonly positiveOutcomeCount: number;
  readonly optOutOrDismissCount: number;
  readonly baselineOutcomeRate: number;
}

export interface OutcomeLoopInput {
  readonly arms: readonly OutcomeArmMetrics[];
  readonly minSampleSize?: number;
  readonly maxOptOutRate?: number;
  readonly minPromotionUplift?: number;
}

type ArmDecision = 'promote' | 'hold' | 'throttle' | 'suppress';

interface ScoredOutcomeArm {
  readonly armId: string;
  readonly triggerType: OutcomeArmMetrics['triggerType'];
  readonly deliveredCount: number;
  readonly outcomeRate: number;
  readonly wilsonLowerBound: number;
  readonly upliftVsBaseline: number;
  readonly optOutRate: number;
  readonly decision: ArmDecision;
  readonly rationale: string;
}

interface OutcomeLoopReport {
  readonly totalArms: number;
  readonly promotedCount: number;
  readonly suppressedCount: number;
  readonly throttledCount: number;
  readonly heldCount: number;
  readonly meanUplift: number;
  readonly arms: readonly ScoredOutcomeArm[];
}

const DEFAULT_MIN_SAMPLE = 30;
const DEFAULT_MAX_OPT_OUT = 0.15;
const DEFAULT_MIN_UPLIFT = 0.05;
const Z_95 = 1.96;

function computeWilsonLowerBound(successes: number, total: number): number {
  if (total <= 0) return 0;
  const p = Math.min(1, Math.max(0, successes / total));
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const margin = Z_95 * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return Math.max(0, (center - margin) / denom);
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

interface ArmClassificationContext {
  readonly deliveredCount: number;
  readonly baselineOutcomeRate: number;
  readonly outcomeRate: number;
  readonly wilsonLower: number;
  readonly uplift: number;
  readonly optOutRate: number;
  readonly minSample: number;
  readonly maxOptOut: number;
  readonly minUplift: number;
}

function classifyArmDecision(ctx: ArmClassificationContext): {
  decision: ArmDecision;
  rationale: string;
} {
  if (ctx.optOutRate >= ctx.maxOptOut && ctx.deliveredCount >= 10) {
    return {
      decision: 'suppress',
      rationale: `Opt-out/dismiss rate (${(ctx.optOutRate * 100).toFixed(1)}%) breaches fatigue guardrail (${(ctx.maxOptOut * 100).toFixed(1)}%).`,
    };
  }
  if (ctx.deliveredCount < ctx.minSample) {
    return {
      decision: 'hold',
      rationale: `Insufficient sample size (${ctx.deliveredCount}/${ctx.minSample}); continue collecting closed-loop outcomes.`,
    };
  }
  if (ctx.wilsonLower >= ctx.baselineOutcomeRate + ctx.minUplift) {
    return {
      decision: 'promote',
      rationale: `Wilson 95% lower bound (${(ctx.wilsonLower * 100).toFixed(1)}%) clears baseline + ${(ctx.minUplift * 100).toFixed(1)}% uplift threshold.`,
    };
  }
  if (ctx.uplift < 0) {
    return {
      decision: 'throttle',
      rationale: `Observed outcome rate (${(ctx.outcomeRate * 100).toFixed(1)}%) underperforms baseline (${(ctx.baselineOutcomeRate * 100).toFixed(1)}%).`,
    };
  }
  return {
    decision: 'hold',
    rationale: `Positive point uplift (${(ctx.uplift * 100).toFixed(1)}%) not yet statistically separated at 95% Wilson lower bound.`,
  };
}

export function scoreOutcomeLoops(input: OutcomeLoopInput): OutcomeLoopReport {
  const minSample = input.minSampleSize ?? DEFAULT_MIN_SAMPLE;
  const maxOptOut = input.maxOptOutRate ?? DEFAULT_MAX_OPT_OUT;
  const minUplift = input.minPromotionUplift ?? DEFAULT_MIN_UPLIFT;

  const scored: ScoredOutcomeArm[] = input.arms.map((arm) => {
    const safeDelivered = Math.max(0, arm.deliveredCount);
    const safePositive = Math.min(safeDelivered, Math.max(0, arm.positiveOutcomeCount));
    const safeOptOut = Math.min(safeDelivered, Math.max(0, arm.optOutOrDismissCount));
    const outcomeRate = safeDelivered > 0 ? safePositive / safeDelivered : 0;
    const optOutRate = safeDelivered > 0 ? safeOptOut / safeDelivered : 0;
    const wilsonLower = computeWilsonLowerBound(safePositive, safeDelivered);
    const uplift = outcomeRate - arm.baselineOutcomeRate;
    const { decision, rationale } = classifyArmDecision({
      deliveredCount: safeDelivered,
      baselineOutcomeRate: arm.baselineOutcomeRate,
      outcomeRate,
      wilsonLower,
      uplift,
      optOutRate,
      minSample,
      maxOptOut,
      minUplift,
    });

    return {
      armId: arm.armId,
      triggerType: arm.triggerType,
      deliveredCount: safeDelivered,
      outcomeRate: round4(outcomeRate),
      wilsonLowerBound: round4(wilsonLower),
      upliftVsBaseline: round4(uplift),
      optOutRate: round4(optOutRate),
      decision,
      rationale,
    };
  });

  const meanUplift =
    scored.length > 0
      ? round4(scored.reduce((sum, a) => sum + a.upliftVsBaseline, 0) / scored.length)
      : 0;

  return {
    totalArms: scored.length,
    promotedCount: scored.filter((a) => a.decision === 'promote').length,
    suppressedCount: scored.filter((a) => a.decision === 'suppress').length,
    throttledCount: scored.filter((a) => a.decision === 'throttle').length,
    heldCount: scored.filter((a) => a.decision === 'hold').length,
    meanUplift,
    arms: scored,
  };
}

/**
 * Sequential Online Experimentation & Guardrail Gate (mSPRT)
 *
 * Replaces static env-flag rollouts with an always-valid mixture Sequential
 * Probability Ratio Test (mSPRT, Johari et al.) plus strict guardrail checks
 * (p95 latency, error rate, abandonment / safety ceilings).
 *
 * Key statistical guarantees:
 *  - Continuous peeking without p-hacking: Type-I error stays <= alpha at every
 *    sample size via normal-mixture Bayes factor `Lambda_n` and always-valid
 *    confidence sequence `[lower, upper]`.
 *  - Guardrail breaches immediately trigger `rollback` regardless of primary lift.
 *  - Supports sample-size caps (`maxSamplesPerArm`) for bounded experiment duration.
 *
 * @module services/experiments/sequential-experiment-gate
 */

type SequentialDecision = 'ship' | 'rollback' | 'keep_running' | 'inconclusive_cap_reached';

export interface ArmSummary {
  samples: number;
  mean: number;
  variance: number;
}

export interface GuardrailMetricInput {
  name: string;
  controlValue: number;
  treatmentValue: number;
  /** Maximum allowed absolute increase (treatment - control) before rollback. */
  maxAllowedDelta: number;
  /** Optional absolute ceiling on treatmentValue regardless of control. */
  hardCeiling?: number;
}

export interface SequentialExperimentInput {
  experimentId: string;
  control: ArmSummary;
  treatment: ArmSummary;
  /** Significance level (default 0.05). */
  alpha?: number;
  /** Prior mixing variance tau^2 on true effect size (default 0.04). */
  mixingVariance?: number;
  /** Minimum samples per arm before declaring a ship decision (default 100). */
  minSamplesPerArm?: number;
  /** Optional hard sample cap per arm after which experiment stops as inconclusive. */
  maxSamplesPerArm?: number;
  /** Minimum lift required on lower confidence bound to ship (default 0). */
  minDetectableLift?: number;
  guardrails?: GuardrailMetricInput[];
}

interface GuardrailCheckResult {
  name: string;
  delta: number;
  passed: boolean;
  reason?: string;
}

export interface SequentialGateResult {
  experimentId: string;
  decision: SequentialDecision;
  rationale: string;
  lift: number;
  relativeLiftPct: number | null;
  standardError: number;
  bayesFactor: number;
  alwaysValidPValue: number;
  alwaysValidCi: { lower: number; upper: number };
  guardrailsPassed: boolean;
  guardrailChecks: GuardrailCheckResult[];
}

const DEFAULT_ALPHA = 0.05;
const DEFAULT_MIXING_VARIANCE = 0.04;
const DEFAULT_MIN_SAMPLES = 100;
const EPSILON_VARIANCE = 1e-9;

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function evaluateGuardrails(guardrails: GuardrailMetricInput[]): GuardrailCheckResult[] {
  return guardrails.map((g) => {
    const delta = round4(g.treatmentValue - g.controlValue);
    if (g.hardCeiling !== undefined && g.treatmentValue > g.hardCeiling) {
      return {
        name: g.name,
        delta,
        passed: false,
        reason: `Treatment ${g.treatmentValue} exceeds hard ceiling ${g.hardCeiling}`,
      };
    }
    if (delta > g.maxAllowedDelta) {
      return {
        name: g.name,
        delta,
        passed: false,
        reason: `Delta +${delta} exceeds max allowed regression +${g.maxAllowedDelta}`,
      };
    }
    return { name: g.name, delta, passed: true };
  });
}

function computeMsprtStats(
  control: ArmSummary,
  treatment: ArmSummary,
  alpha: number,
  tauSq: number
): {
  lift: number;
  se: number;
  bayesFactor: number;
  alwaysValidPValue: number;
  ciHalfWidth: number;
} {
  const nC = Math.max(1, control.samples);
  const nT = Math.max(1, treatment.samples);
  const varC = Math.max(EPSILON_VARIANCE, control.variance);
  const varT = Math.max(EPSILON_VARIANCE, treatment.variance);
  const v = varC / nC + varT / nT;
  const se = Math.sqrt(v);
  const lift = treatment.mean - control.mean;

  // Normal-mixture SPRT Bayes factor:
  // Lambda = sqrt(v / (v + tau^2)) * exp((tau^2 * lift^2) / (2 * v * (v + tau^2)))
  const denom = v + tauSq;
  const logLambda = 0.5 * Math.log(v / denom) + (tauSq * lift * lift) / (2 * v * denom);
  const clampedLog = Math.min(logLambda, 50);
  const bayesFactor = Math.exp(clampedLog);
  const alwaysValidPValue = Math.min(1, 1 / Math.max(1, bayesFactor));

  // Always-valid (1 - alpha) confidence sequence half-width:
  // halfWidth = sqrt((v * (v + tau^2) / tau^2) * (2 * ln(1/alpha) + ln((v + tau^2)/v)))
  const inside = ((v * denom) / tauSq) * (2 * Math.log(1 / alpha) + Math.log(denom / v));
  const ciHalfWidth = Math.sqrt(Math.max(0, inside));

  return { lift, se, bayesFactor, alwaysValidPValue, ciHalfWidth };
}

function chooseSequentialDecision(params: {
  guardrailChecks: GuardrailCheckResult[];
  minObserved: number;
  minSamples: number;
  maxSamplesPerArm?: number;
  alwaysValidPValue: number;
  alpha: number;
  ciLower: number;
  ciUpper: number;
  minLift: number;
}): { decision: SequentialDecision; rationale: string } {
  const failedGuardrails = params.guardrailChecks.filter((g) => !g.passed);
  if (failedGuardrails.length > 0) {
    const names = failedGuardrails.map((g) => g.name).join(', ');
    return { decision: 'rollback', rationale: `Guardrail violation detected on: ${names}` };
  }

  const significant =
    params.minObserved >= params.minSamples && params.alwaysValidPValue <= params.alpha;
  if (significant && params.ciUpper < 0) {
    return {
      decision: 'rollback',
      rationale: `Statistically significant negative treatment effect (always-valid p=${round4(params.alwaysValidPValue)} <= ${params.alpha})`,
    };
  }
  if (significant && params.ciLower >= params.minLift) {
    return {
      decision: 'ship',
      rationale: `Always-valid positive lift confirmed (CI [${params.ciLower}, ${params.ciUpper}], p=${round4(params.alwaysValidPValue)} <= ${params.alpha})`,
    };
  }
  if (params.maxSamplesPerArm !== undefined && params.minObserved >= params.maxSamplesPerArm) {
    return {
      decision: 'inconclusive_cap_reached',
      rationale: `Reached max sample cap (${params.maxSamplesPerArm} per arm) without crossing boundary`,
    };
  }
  return {
    decision: 'keep_running',
    rationale: 'Sequential evidence has not crossed the always-valid decision boundary yet',
  };
}

export function evaluateSequentialExperimentGate(
  input: SequentialExperimentInput
): SequentialGateResult {
  const alpha =
    input.alpha !== undefined && input.alpha > 0 && input.alpha < 1 ? input.alpha : DEFAULT_ALPHA;
  const tauSq =
    input.mixingVariance !== undefined && input.mixingVariance > 0
      ? input.mixingVariance
      : DEFAULT_MIXING_VARIANCE;
  const minSamples = input.minSamplesPerArm ?? DEFAULT_MIN_SAMPLES;
  const minLift = input.minDetectableLift ?? 0;

  const guardrailChecks = evaluateGuardrails(input.guardrails ?? []);
  const guardrailsPassed = guardrailChecks.every((g) => g.passed);

  const stats = computeMsprtStats(input.control, input.treatment, alpha, tauSq);
  const ciLower = round4(stats.lift - stats.ciHalfWidth);
  const ciUpper = round4(stats.lift + stats.ciHalfWidth);
  const relativeLiftPct =
    Math.abs(input.control.mean) > EPSILON_VARIANCE
      ? round4((stats.lift / Math.abs(input.control.mean)) * 100)
      : null;

  const { decision, rationale } = chooseSequentialDecision({
    guardrailChecks,
    minObserved: Math.min(input.control.samples, input.treatment.samples),
    minSamples,
    maxSamplesPerArm: input.maxSamplesPerArm,
    alwaysValidPValue: stats.alwaysValidPValue,
    alpha,
    ciLower,
    ciUpper,
    minLift,
  });

  return {
    experimentId: input.experimentId,
    decision,
    rationale,
    lift: round4(stats.lift),
    relativeLiftPct,
    standardError: round4(stats.se),
    bayesFactor: round4(stats.bayesFactor),
    alwaysValidPValue: round4(stats.alwaysValidPValue),
    alwaysValidCi: { lower: ciLower, upper: ciUpper },
    guardrailsPassed,
    guardrailChecks,
  };
}

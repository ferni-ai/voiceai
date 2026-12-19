/**
 * Online Sequential Experimentation & Guardrail SPRT Evaluator.
 *
 * Pure L2/L3 experimentation engine replacing static boolean feature-flag
 * rollouts with statistically valid Sequential Probability Ratio Testing (SPRT)
 * plus multi-metric guardrail enforcement (latency, perceptual MOS, safety,
 * error rate) for deterministic `auto_ship`, `auto_halt_guardrail`,
 * `reject_no_lift`, and `continue_collecting` decisions.
 *
 * Zero vendor SDKs, zero network I/O, zero PII logging.
 *
 * @module services/platform/sequential-experiment-guardrail
 */

type ExperimentDecision =
  'auto_ship' | 'auto_halt_guardrail' | 'reject_no_lift' | 'continue_collecting';

export interface ExperimentArmStats {
  readonly exposures: number;
  readonly conversions: number;
  readonly p95LatencyMs: number;
  readonly meanUtmosScore: number;
  readonly errorRate: number;
  readonly safetyIncidentRate: number;
}

export interface ExperimentGuardrailPolicy {
  readonly alpha: number;
  readonly beta: number;
  readonly minExposuresPerArm: number;
  readonly minRelativeLift: number;
  readonly maxLatencyRegressionMs: number;
  readonly maxMosDrop: number;
  readonly maxErrorRateIncrease: number;
  readonly maxSafetyIncidentIncrease: number;
}

export interface SequentialExperimentResult {
  readonly experimentId: string;
  readonly decision: ExperimentDecision;
  readonly controlRate: number;
  readonly treatmentRate: number;
  readonly relativeLift: number;
  readonly logLikelihoodRatio: number;
  readonly upperBoundary: number;
  readonly lowerBoundary: number;
  readonly guardrailBreaches: readonly string[];
}

export const DEFAULT_EXPERIMENT_GUARDRAIL_POLICY: ExperimentGuardrailPolicy = {
  alpha: 0.05,
  beta: 0.2,
  minExposuresPerArm: 100,
  minRelativeLift: 0.05,
  maxLatencyRegressionMs: 45,
  maxMosDrop: 0.15,
  maxErrorRateIncrease: 0.01,
  maxSafetyIncidentIncrease: 0.0005,
};

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function clampProb(value: number): number {
  return Math.min(0.9999, Math.max(0.0001, value));
}

function evaluateGuardrails(
  control: ExperimentArmStats,
  treatment: ExperimentArmStats,
  policy: ExperimentGuardrailPolicy
): string[] {
  const breaches: string[] = [];
  if (treatment.p95LatencyMs - control.p95LatencyMs > policy.maxLatencyRegressionMs) {
    breaches.push('LATENCY_P95_GUARDRAIL_BREACHED');
  }
  if (control.meanUtmosScore - treatment.meanUtmosScore > policy.maxMosDrop) {
    breaches.push('PERCEPTUAL_MOS_GUARDRAIL_BREACHED');
  }
  if (treatment.errorRate - control.errorRate > policy.maxErrorRateIncrease) {
    breaches.push('ERROR_RATE_GUARDRAIL_BREACHED');
  }
  if (
    treatment.safetyIncidentRate - control.safetyIncidentRate >
    policy.maxSafetyIncidentIncrease
  ) {
    breaches.push('SAFETY_INCIDENT_GUARDRAIL_BREACHED');
  }
  return breaches;
}

function computeBernoulliLlr(
  conversions: number,
  exposures: number,
  p0: number,
  p1: number
): number {
  const failures = Math.max(0, exposures - conversions);
  const c0 = clampProb(p0);
  const c1 = clampProb(p1);
  return conversions * Math.log(c1 / c0) + failures * Math.log((1 - c1) / (1 - c0));
}

/**
 * Evaluates control vs. treatment experiment telemetry using Wald's SPRT
 * boundaries gated by hard multi-metric guardrails.
 */
export function evaluateSequentialExperiment(
  experimentId: string,
  control: ExperimentArmStats,
  treatment: ExperimentArmStats,
  policy: ExperimentGuardrailPolicy = DEFAULT_EXPERIMENT_GUARDRAIL_POLICY
): SequentialExperimentResult {
  const controlRate = control.exposures > 0 ? control.conversions / control.exposures : 0;
  const treatmentRate = treatment.exposures > 0 ? treatment.conversions / treatment.exposures : 0;
  const relativeLift = controlRate > 0 ? (treatmentRate - controlRate) / controlRate : 0;

  const upperBoundary = round4(Math.log((1 - policy.beta) / policy.alpha));
  const lowerBoundary = round4(Math.log(policy.beta / (1 - policy.alpha)));

  const p0 = clampProb(controlRate);
  const p1 = clampProb(p0 * (1 + policy.minRelativeLift));
  const llr = round4(computeBernoulliLlr(treatment.conversions, treatment.exposures, p0, p1));

  const guardrailBreaches = evaluateGuardrails(control, treatment, policy);
  const hasMinSamples =
    control.exposures >= policy.minExposuresPerArm &&
    treatment.exposures >= policy.minExposuresPerArm;

  let decision: ExperimentDecision = 'continue_collecting';
  if (guardrailBreaches.length > 0) {
    decision = 'auto_halt_guardrail';
  } else if (hasMinSamples && llr >= upperBoundary) {
    decision = 'auto_ship';
  } else if (hasMinSamples && llr <= lowerBoundary) {
    decision = 'reject_no_lift';
  }

  return {
    experimentId,
    decision,
    controlRate: round4(controlRate),
    treatmentRate: round4(treatmentRate),
    relativeLift: round4(relativeLift),
    logLikelihoodRatio: llr,
    upperBoundary,
    lowerBoundary,
    guardrailBreaches,
  };
}

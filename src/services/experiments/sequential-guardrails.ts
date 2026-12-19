/**
 * Online Sequential Experimentation & Guardrail Evaluator (mSPRT).
 *
 * Computes anytime-valid mixture Sequential Probability Ratio Test (mSPRT)
 * e-values and p-values so online experiments can be continuously monitored
 * without peeking alpha-inflation, paired with fail-closed SLO/safety
 * guardrails that trigger immediate rollback on any degradation.
 *
 * @module services/experiments/sequential-guardrails
 */

type SequentialDecision = 'continue' | 'promote' | 'rollback_guardrail' | 'stop_futility';

export interface ExperimentArmStats {
  readonly samples: number;
  readonly mean: number;
  readonly variance: number;
}

export interface ExperimentGuardrailMetrics {
  readonly audioMos?: number;
  readonly g2gP95Ms?: number;
  readonly errorRate?: number;
  readonly unsafeSpeculationRate?: number;
}

interface SequentialGuardrailPolicy {
  readonly alpha?: number;
  readonly minSamplesPerArm?: number;
  readonly maxSamplesPerArm?: number;
  readonly minRelativeLift?: number;
  readonly priorVarianceTauSq?: number;
  readonly mosMin?: number;
  readonly g2gP95MaxMs?: number;
  readonly errorRateMax?: number;
}

export interface SequentialExperimentInput {
  readonly experimentId: string;
  readonly control: ExperimentArmStats;
  readonly treatment: ExperimentArmStats;
  readonly guardrails?: ExperimentGuardrailMetrics;
  readonly policy?: SequentialGuardrailPolicy;
}

interface SequentialExperimentEvaluation {
  readonly experimentId: string;
  readonly decision: SequentialDecision;
  readonly lift: number;
  readonly relativeLift: number;
  readonly eValue: number;
  readonly anytimePValue: number;
  readonly guardrailBreaches: readonly string[];
  readonly reasons: readonly string[];
}

const DEFAULT_ALPHA = 0.05;
const DEFAULT_MIN_SAMPLES = 100;
const DEFAULT_MAX_SAMPLES = 5000;
const DEFAULT_MIN_REL_LIFT = 0.01;
const DEFAULT_PRIOR_TAU_SQ = 0.04;
const DEFAULT_MOS_MIN = 3.6;
const DEFAULT_G2G_P95_MAX_MS = 850;
const DEFAULT_ERROR_RATE_MAX = 0.02;

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

function checkGuardrails(
  metrics: ExperimentGuardrailMetrics | undefined,
  policy: SequentialGuardrailPolicy
): string[] {
  if (!metrics) return [];
  const breaches: string[] = [];
  const mosMin = policy.mosMin ?? DEFAULT_MOS_MIN;
  const g2gMax = policy.g2gP95MaxMs ?? DEFAULT_G2G_P95_MAX_MS;
  const errMax = policy.errorRateMax ?? DEFAULT_ERROR_RATE_MAX;

  if (typeof metrics.unsafeSpeculationRate === 'number' && metrics.unsafeSpeculationRate > 0) {
    breaches.push(`unsafe_speculation_rate:${metrics.unsafeSpeculationRate}>0`);
  }
  if (typeof metrics.audioMos === 'number' && metrics.audioMos < mosMin) {
    breaches.push(`audio_mos:${metrics.audioMos}<${mosMin}`);
  }
  if (typeof metrics.g2gP95Ms === 'number' && metrics.g2gP95Ms > g2gMax) {
    breaches.push(`g2g_p95_ms:${metrics.g2gP95Ms}>${g2gMax}`);
  }
  if (typeof metrics.errorRate === 'number' && metrics.errorRate > errMax) {
    breaches.push(`error_rate:${metrics.errorRate}>${errMax}`);
  }
  return breaches;
}

/**
 * Compute normal-mixture SPRT e-value:
 *   E = sqrt(sigma2 / (sigma2 + tau2)) * exp( (tau2 * diff^2) / (2 * sigma2 * (sigma2 + tau2)) )
 * where sigma2 = Var(diff) = var_c / n_c + var_t / n_t.
 */
function computeMsprtEValue(
  diff: number,
  control: ExperimentArmStats,
  treatment: ExperimentArmStats,
  tauSq: number
): number {
  const nC = Math.max(1, control.samples);
  const nT = Math.max(1, treatment.samples);
  const varC = Math.max(1e-6, control.variance);
  const varT = Math.max(1e-6, treatment.variance);
  const sigmaSq = varC / nC + varT / nT;
  const denom = sigmaSq + tauSq;
  const exponent = Math.min(60, (tauSq * diff * diff) / (2 * sigmaSq * denom));
  const eVal = Math.sqrt(sigmaSq / denom) * Math.exp(exponent);
  return Number.isFinite(eVal) ? Math.max(1e-6, eVal) : 1e6;
}

function decideSequentialAction(params: {
  guardrailBreaches: readonly string[];
  minArmSamples: number;
  minSamples: number;
  maxSamples: number;
  anytimePValue: number;
  alpha: number;
  lift: number;
  relativeLift: number;
  minRelLift: number;
}): { decision: SequentialDecision; reasons: string[] } {
  if (params.guardrailBreaches.length > 0) {
    return { decision: 'rollback_guardrail', reasons: ['guardrail_breach_immediate_rollback'] };
  }
  if (params.minArmSamples < params.minSamples) {
    return {
      decision: 'continue',
      reasons: [`below_min_samples:${params.minArmSamples}<${params.minSamples}`],
    };
  }
  if (params.anytimePValue <= params.alpha && params.relativeLift >= params.minRelLift) {
    return {
      decision: 'promote',
      reasons: [`msprt_significant:p=${params.anytimePValue}<=${params.alpha}`],
    };
  }
  if (params.anytimePValue <= params.alpha && params.lift < 0) {
    return {
      decision: 'rollback_guardrail',
      reasons: [`msprt_negative_regression:p=${params.anytimePValue}`],
    };
  }
  if (params.minArmSamples >= params.maxSamples) {
    return {
      decision: 'stop_futility',
      reasons: [`max_samples_reached_without_lift:${params.minArmSamples}>=${params.maxSamples}`],
    };
  }
  return { decision: 'continue', reasons: ['insufficient_evidence_continue'] };
}

/**
 * Evaluate an online experiment with anytime-valid mSPRT + fail-closed guardrails.
 */
export function evaluateSequentialExperiment(
  input: SequentialExperimentInput
): SequentialExperimentEvaluation {
  const policy = input.policy ?? {};
  const alpha = Math.max(0.001, Math.min(0.25, policy.alpha ?? DEFAULT_ALPHA));
  const minSamples = Math.max(10, policy.minSamplesPerArm ?? DEFAULT_MIN_SAMPLES);
  const maxSamples = Math.max(minSamples, policy.maxSamplesPerArm ?? DEFAULT_MAX_SAMPLES);
  const minRelLift = policy.minRelativeLift ?? DEFAULT_MIN_REL_LIFT;
  const tauSq = Math.max(1e-4, policy.priorVarianceTauSq ?? DEFAULT_PRIOR_TAU_SQ);

  const lift = round4(input.treatment.mean - input.control.mean);
  const denomBase = Math.abs(input.control.mean) > 1e-6 ? Math.abs(input.control.mean) : 1;
  const relativeLift = round4(lift / denomBase);

  const eValue = round4(computeMsprtEValue(lift, input.control, input.treatment, tauSq));
  const anytimePValue = round4(Math.min(1, 1 / Math.max(1, eValue)));
  const guardrailBreaches = checkGuardrails(input.guardrails, policy);
  const minArmSamples = Math.min(input.control.samples, input.treatment.samples);
  const { decision, reasons } = decideSequentialAction({
    guardrailBreaches,
    minArmSamples,
    minSamples,
    maxSamples,
    anytimePValue,
    alpha,
    lift,
    relativeLift,
    minRelLift,
  });

  return {
    experimentId: input.experimentId,
    decision,
    lift,
    relativeLift,
    eValue,
    anytimePValue,
    guardrailBreaches,
    reasons,
  };
}

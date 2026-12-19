/**
 * Online Experimentation & Always-Valid Sequential Guardrail Engine.
 *
 * Pure, deterministic replacement for static env-flag sprawl:
 * - SHA-256 salt-hashed deterministic cohort bucketing across weighted variants.
 * - Always-valid mixture Sequential Probability Ratio Test (mSPRT) e-value / p-value
 *   enabling continuous peeking without Type-I error inflation.
 * - Hard guardrail kill-switches (latency, error rate, safety) emitting rollout verdicts.
 */

import { createHash } from 'crypto';

export interface ExperimentVariantSpec {
  readonly name: string;
  readonly weight: number;
}

export interface ArmMetricSnapshot {
  readonly samples: number;
  readonly successes: number;
  readonly guardrails: Readonly<Record<string, number>>;
}

export interface GuardrailThreshold {
  readonly metric: string;
  readonly direction: 'max_increase' | 'max_decrease';
  readonly maxDelta: number;
}

export interface SequentialExperimentPolicy {
  readonly alpha: number;
  readonly minSamplesPerArm: number;
  readonly priorVarianceTauSq: number;
  readonly guardrails: readonly GuardrailThreshold[];
}

interface GuardrailBreach {
  readonly metric: string;
  readonly controlValue: number;
  readonly treatmentValue: number;
  readonly delta: number;
  readonly maxDelta: number;
}

export interface SequentialExperimentReport {
  readonly verdict:
    'ship_treatment' | 'keep_control' | 'rollback_guardrail' | 'continue_collecting';
  readonly controlRate: number;
  readonly treatmentRate: number;
  readonly absoluteLift: number;
  readonly eValue: number;
  readonly alwaysValidPValue: number;
  readonly statisticallySignificant: boolean;
  readonly guardrailBreaches: readonly GuardrailBreach[];
  readonly reasoning: string;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Deterministically assigns a subject to a weighted experiment variant using SHA-256.
 */
export function assignExperimentBucket(
  experimentId: string,
  subjectId: string,
  variants: readonly ExperimentVariantSpec[]
): string | null {
  const valid = variants.filter((v) => v.weight > 0 && Number.isFinite(v.weight));
  const totalWeight = valid.reduce((acc, v) => acc + v.weight, 0);
  if (valid.length === 0 || totalWeight <= 0) return null;

  const digest = createHash('sha256').update(`${experimentId}::${subjectId}`).digest();
  const unit = digest.readUInt32BE(0) / 0x100000000;
  const target = unit * totalWeight;

  let cumulative = 0;
  for (const variant of valid) {
    cumulative += variant.weight;
    if (target < cumulative) return variant.name;
  }
  return valid[valid.length - 1]?.name ?? null;
}

function evaluateGuardrails(
  control: ArmMetricSnapshot,
  treatment: ArmMetricSnapshot,
  rules: readonly GuardrailThreshold[]
): GuardrailBreach[] {
  const breaches: GuardrailBreach[] = [];
  for (const rule of rules) {
    const cVal = control.guardrails[rule.metric];
    const tVal = treatment.guardrails[rule.metric];
    if (cVal === undefined || tVal === undefined) continue;
    const delta = tVal - cVal;
    const violated =
      rule.direction === 'max_increase' ? delta > rule.maxDelta : -delta > rule.maxDelta;
    if (violated) {
      breaches.push({
        metric: rule.metric,
        controlValue: round4(cVal),
        treatmentValue: round4(tVal),
        delta: round4(delta),
        maxDelta: rule.maxDelta,
      });
    }
  }
  return breaches;
}

function computeMsprtEValue(
  controlRate: number,
  treatmentRate: number,
  controlN: number,
  treatmentN: number,
  tauSq: number
): number {
  if (controlN <= 0 || treatmentN <= 0) return 1;
  const pooled = (controlRate * controlN + treatmentRate * treatmentN) / (controlN + treatmentN);
  const v = Math.max(1e-6, pooled * (1 - pooled) * (1 / controlN + 1 / treatmentN));
  const safeTauSq = Math.max(1e-6, tauSq);
  const diff = treatmentRate - controlRate;
  const exponent = (safeTauSq * diff * diff) / (2 * v * (v + safeTauSq));
  const eVal = Math.sqrt(v / (v + safeTauSq)) * Math.exp(Math.min(50, exponent));
  return Number.isFinite(eVal) ? eVal : 1;
}

/**
 * Evaluates a running online experiment using always-valid sequential testing (mSPRT)
 * and hard guardrail kill-switches.
 */
export function evaluateSequentialExperiment(
  control: ArmMetricSnapshot,
  treatment: ArmMetricSnapshot,
  policy: SequentialExperimentPolicy
): SequentialExperimentReport {
  const controlRate = control.samples > 0 ? control.successes / control.samples : 0;
  const treatmentRate = treatment.samples > 0 ? treatment.successes / treatment.samples : 0;
  const absoluteLift = treatmentRate - controlRate;
  const guardrailBreaches = evaluateGuardrails(control, treatment, policy.guardrails);

  const eValue = computeMsprtEValue(
    controlRate,
    treatmentRate,
    control.samples,
    treatment.samples,
    policy.priorVarianceTauSq
  );
  const alwaysValidPValue = Math.min(1, 1 / Math.max(1, eValue));
  const hasMinSamples =
    control.samples >= policy.minSamplesPerArm && treatment.samples >= policy.minSamplesPerArm;
  const statisticallySignificant = hasMinSamples && alwaysValidPValue <= policy.alpha;

  let verdict: SequentialExperimentReport['verdict'] = 'continue_collecting';
  let reasoning = 'insufficient_evidence_continue_experiment';

  if (guardrailBreaches.length > 0) {
    verdict = 'rollback_guardrail';
    reasoning = 'guardrail_kill_switch_triggered';
  } else if (statisticallySignificant && absoluteLift > 0) {
    verdict = 'ship_treatment';
    reasoning = 'always_valid_positive_lift_exceeds_alpha_threshold';
  } else if (statisticallySignificant && absoluteLift < 0) {
    verdict = 'keep_control';
    reasoning = 'always_valid_negative_lift_detected';
  }

  return {
    verdict,
    controlRate: round4(controlRate),
    treatmentRate: round4(treatmentRate),
    absoluteLift: round4(absoluteLift),
    eValue: round4(eValue),
    alwaysValidPValue: round4(alwaysValidPValue),
    statisticallySignificant,
    guardrailBreaches,
    reasoning,
  };
}

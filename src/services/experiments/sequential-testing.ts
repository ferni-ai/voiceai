/**
 * Always-valid sequential hypothesis testing (mSPRT) and automated guardrail
 * metric gating for online experiments.
 *
 * Unlike fixed-horizon z/t tests whose Type I error inflates under continuous
 * peeking, the mixture Sequential Probability Ratio Test (Johari et al., 2017)
 * maintains valid anytime p-values `p_n = min(1, 1 / Lambda_n)` across
 * arbitrary stopping times and pairs winner graduation with hard guardrail
 * regression checks (latency, error rate, safety).
 *
 * @module services/experiments/sequential-testing
 */

import { flagOn, type Env } from '../../config/env-flag.js';

export function sequentialGuardrailsEnabled(env: Env = process.env): boolean {
  return flagOn('SEQUENTIAL_EXPERIMENT_GUARDRAILS', env);
}

interface BinaryVariantSample {
  readonly id: string;
  readonly trials: number;
  readonly conversions: number;
}

interface GuardrailMetricSample {
  readonly name: string;
  /** 'higher_is_worse' for latency/error rate; 'lower_is_worse' for MOS/retention */
  readonly direction: 'higher_is_worse' | 'lower_is_worse';
  readonly controlMean: number;
  readonly treatmentMean: number;
  /** Maximum tolerated relative degradation (e.g. 0.05 = 5%) */
  readonly maxDegradationRatio: number;
  readonly sampleSize: number;
}

interface SequentialDecision {
  readonly decision: 'ship_treatment' | 'halt_guardrail' | 'continue';
  readonly alwaysValidPValue: number;
  readonly likelihoodRatio: number;
  readonly relativeLift: number;
  readonly breachedGuardrails: readonly string[];
}

/**
 * Compute the always-valid mixture Sequential Probability Ratio Test (mSPRT)
 * likelihood ratio and anytime p-value for two Bernoulli arms (control vs
 * treatment), using mixing variance `tauSq` (default 0.01, calibrated for
 * typical 1–20% lift detection).
 */
function computeMsprt(
  control: BinaryVariantSample,
  treatment: BinaryVariantSample,
  tauSq = 0.01
): { likelihoodRatio: number; alwaysValidPValue: number; relativeLift: number } {
  const nC = Math.max(1, control.trials);
  const nT = Math.max(1, treatment.trials);
  const pC = Math.max(0, Math.min(1, control.conversions / nC));
  const pT = Math.max(0, Math.min(1, treatment.conversions / nT));

  const delta = pT - pC;
  const relativeLift = pC > 0 ? delta / pC : delta > 0 ? 1 : 0;

  // Pooled variance of the difference in sample proportions
  const v = (pC * (1 - pC)) / nC + (pT * (1 - pT)) / nT;
  if (v <= 1e-12 || !Number.isFinite(v)) {
    return { likelihoodRatio: 1, alwaysValidPValue: 1, relativeLift };
  }

  const ratio = v / (v + tauSq);
  const exponent = (delta * delta * tauSq) / (2 * v * (v + tauSq));
  // Clamp exponent to avoid IEEE-754 overflow on huge effects
  const lambda = Math.sqrt(ratio) * Math.exp(Math.min(exponent, 500));
  const pValue = Math.min(1, 1 / Math.max(1e-12, lambda));

  return {
    likelihoodRatio: Number.isFinite(lambda) ? lambda : Number.MAX_SAFE_INTEGER,
    alwaysValidPValue: pValue,
    relativeLift,
  };
}

/**
 * Evaluate whether any guardrail metric regressed past its tolerated relative
 * degradation threshold (requiring at least `minGuardrailSamples` observations).
 */
function findBreachedGuardrails(
  guardrails: readonly GuardrailMetricSample[],
  minGuardrailSamples = 30
): string[] {
  const breached: string[] = [];
  for (const g of guardrails) {
    if (g.sampleSize < minGuardrailSamples) continue;
    const denom = Math.max(Math.abs(g.controlMean), 1e-9);
    const degradation =
      g.direction === 'higher_is_worse'
        ? (g.treatmentMean - g.controlMean) / denom
        : (g.controlMean - g.treatmentMean) / denom;
    if (degradation > g.maxDegradationRatio) {
      breached.push(g.name);
    }
  }
  return breached;
}

/**
 * Always-valid sequential experiment evaluation with guardrail protection:
 * 1. If any guardrail metric breaches its degradation cap → `halt_guardrail`
 * 2. If anytime mSPRT p-value ≤ alpha AND positive lift AND sufficient samples → `ship_treatment`
 * 3. Otherwise → `continue`
 */
export function evaluateSequentialExperiment(input: {
  control: BinaryVariantSample;
  treatment: BinaryVariantSample;
  guardrails?: readonly GuardrailMetricSample[];
  alpha?: number;
  minTrialsPerArm?: number;
  tauSq?: number;
}): SequentialDecision {
  const alpha = input.alpha ?? 0.05;
  const minTrials = input.minTrialsPerArm ?? 50;
  const { likelihoodRatio, alwaysValidPValue, relativeLift } = computeMsprt(
    input.control,
    input.treatment,
    input.tauSq
  );
  const breachedGuardrails = findBreachedGuardrails(input.guardrails ?? []);

  if (breachedGuardrails.length > 0) {
    return {
      decision: 'halt_guardrail',
      alwaysValidPValue,
      likelihoodRatio,
      relativeLift,
      breachedGuardrails,
    };
  }

  const enoughSamples = input.control.trials >= minTrials && input.treatment.trials >= minTrials;
  if (enoughSamples && relativeLift > 0 && alwaysValidPValue <= alpha) {
    return {
      decision: 'ship_treatment',
      alwaysValidPValue,
      likelihoodRatio,
      relativeLift,
      breachedGuardrails,
    };
  }

  return {
    decision: 'continue',
    alwaysValidPValue,
    likelihoodRatio,
    relativeLift,
    breachedGuardrails,
  };
}

/**
 * N-of-1 & Cohort Stepped-Wedge Causal Lift Estimator for 30/90/365-day life outcomes.
 * Explicitly rejects engagement-only proxy metrics so Moment Radar / PEARL cannot drift.
 */
import { OUTCOME_HORIZONS, type OutcomeHorizonDays } from './life-outcome-ledger.js';
import {
  ENGAGEMENT_ONLY_PROXY_METRICS,
  VERIFIED_OUTCOME_METRICS,
  attributionFail,
  groupSteppedWedgeByPeriod,
  validateOutcomeMetric,
  type AttributionFailure,
  type MetricDirection,
  type SteppedWedgeClusterPeriod,
  type VerifiedOutcomeMetric,
} from './stepped-wedge-metrics.js';

export {
  ENGAGEMENT_ONLY_PROXY_METRICS,
  VERIFIED_OUTCOME_METRICS,
  validateOutcomeMetric,
  type SteppedWedgeClusterPeriod,
};

export interface NOf1LiftInput {
  readonly metric: string;
  readonly horizonDays: OutcomeHorizonDays;
  readonly preObservations: readonly number[];
  readonly postObservations: readonly number[];
  readonly direction?: MetricDirection;
  readonly minSamplesPerPhase?: number;
}

export interface NOf1LiftEstimate {
  readonly ok: true;
  readonly mode: 'n_of_1';
  readonly metric: VerifiedOutcomeMetric;
  readonly horizonDays: OutcomeHorizonDays;
  readonly preMean: number;
  readonly postMean: number;
  readonly orientedLift: number;
  readonly standardError: number;
  readonly ci95Low: number;
  readonly ci95High: number;
  readonly effectSizeD: number;
  readonly verifiedReward: number;
  readonly statisticallyPositive: boolean;
  readonly sampleSize: number;
}

export interface CohortSteppedWedgeInput {
  readonly metric: string;
  readonly horizonDays: OutcomeHorizonDays;
  readonly observations: readonly SteppedWedgeClusterPeriod[];
  readonly direction?: MetricDirection;
  readonly scaleStd?: number;
}

export interface CohortSteppedWedgeEstimate {
  readonly ok: true;
  readonly mode: 'cohort_stepped_wedge';
  readonly metric: VerifiedOutcomeMetric;
  readonly horizonDays: OutcomeHorizonDays;
  readonly weightedLift: number;
  readonly standardError: number;
  readonly ci95Low: number;
  readonly ci95High: number;
  readonly overlappingPeriods: number;
  readonly totalControlSamples: number;
  readonly totalExposedSamples: number;
  readonly verifiedReward: number;
  readonly statisticallyPositive: boolean;
}

export interface OutcomeCalibrationSignal {
  readonly metric: VerifiedOutcomeMetric;
  readonly horizonDays: OutcomeHorizonDays;
  readonly verifiedReward: number;
  readonly confidenceWeight: number;
  readonly sampleSize: number;
}

const HORIZON_SET: ReadonlySet<number> = new Set(OUTCOME_HORIZONS);
const Z_95 = 1.96;
const round6 = (v: number): number => Math.round(v * 1_000_000) / 1_000_000;
const meanOf = (vals: readonly number[]): number => vals.reduce((a, b) => a + b, 0) / vals.length;

function sampleVariance(values: readonly number[], mean: number): number {
  if (values.length <= 1) return 0;
  return values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (values.length - 1);
}

/** Estimates N-of-1 pre/post stepped-wedge causal lift for a verified 30/90/365-day metric. */
export function estimateNOf1Lift(input: NOf1LiftInput): NOf1LiftEstimate | AttributionFailure {
  const metricCheck = validateOutcomeMetric(input.metric);
  if (!metricCheck.ok) return metricCheck;
  if (!HORIZON_SET.has(input.horizonDays)) {
    return attributionFail('invalid_horizon', metricCheck.metric, 'Horizon must be 30, 90, or 365');
  }
  const minSamples = input.minSamplesPerPhase ?? 3;
  if (!Number.isInteger(minSamples) || minSamples < 1) {
    return attributionFail('invalid_input', metricCheck.metric, 'Invalid minSamplesPerPhase');
  }
  if (
    !input.preObservations.every(Number.isFinite) ||
    !input.postObservations.every(Number.isFinite)
  ) {
    return attributionFail('invalid_input', metricCheck.metric, 'Observations must be finite');
  }
  const nPre = input.preObservations.length;
  const nPost = input.postObservations.length;
  if (nPre < minSamples || nPost < minSamples) {
    return attributionFail(
      'insufficient_samples',
      metricCheck.metric,
      'Insufficient phase samples'
    );
  }

  const preMean = meanOf(input.preObservations);
  const postMean = meanOf(input.postObservations);
  const orientedLift = (input.direction === 'lower_is_better' ? -1 : 1) * (postMean - preMean);
  const preVar = sampleVariance(input.preObservations, preMean);
  const postVar = sampleVariance(input.postObservations, postMean);
  const standardError = Math.sqrt(preVar / nPre + postVar / nPost);
  const ci95Low = orientedLift - Z_95 * standardError;
  const ci95High = orientedLift + Z_95 * standardError;

  const df = nPre + nPost - 2;
  const pooledStd = Math.sqrt(df > 0 ? ((nPre - 1) * preVar + (nPost - 1) * postVar) / df : 0);
  const effectSizeD =
    pooledStd > 0 ? orientedLift / pooledStd : orientedLift === 0 ? 0 : Math.sign(orientedLift) * 2;
  const nEff = (2 * nPre * nPost) / (nPre + nPost);
  const verifiedReward = Math.tanh(effectSizeD / 2) * (nEff / (nEff + 4));

  return {
    ok: true,
    mode: 'n_of_1',
    metric: metricCheck.metric,
    horizonDays: input.horizonDays,
    preMean: round6(preMean),
    postMean: round6(postMean),
    orientedLift: round6(orientedLift),
    standardError: round6(standardError),
    ci95Low: round6(ci95Low),
    ci95High: round6(ci95High),
    effectSizeD: round6(effectSizeD),
    verifiedReward: round6(verifiedReward),
    statisticallyPositive: ci95Low > 0,
    sampleSize: nPre + nPost,
  };
}

/** Estimates cohort stepped-wedge causal lift via Mantel-Haenszel period contrasts. */
export function estimateCohortSteppedWedgeLift(
  input: CohortSteppedWedgeInput
): CohortSteppedWedgeEstimate | AttributionFailure {
  const metricCheck = validateOutcomeMetric(input.metric);
  if (!metricCheck.ok) return metricCheck;
  if (!HORIZON_SET.has(input.horizonDays)) {
    return attributionFail('invalid_horizon', metricCheck.metric, 'Horizon must be 30, 90, or 365');
  }
  if (input.observations.length === 0) {
    return attributionFail('insufficient_samples', metricCheck.metric, 'Observations required');
  }
  const scaleStd = input.scaleStd ?? 1;
  if (!Number.isFinite(scaleStd) || scaleStd <= 0) {
    return attributionFail('invalid_input', metricCheck.metric, 'scaleStd must be positive finite');
  }
  const byPeriod = groupSteppedWedgeByPeriod(input.observations);
  if (!byPeriod) {
    return attributionFail('invalid_input', metricCheck.metric, 'Invalid cluster observation');
  }

  const sign = input.direction === 'lower_is_better' ? -1 : 1;
  const contrasts: Array<{ readonly diff: number; readonly weight: number }> = [];
  let totalControlSamples = 0;
  let totalExposedSamples = 0;
  for (const b of byPeriod.values()) {
    if (b.ctrlN === 0 || b.expN === 0) continue;
    contrasts.push({
      diff: sign * (b.expSum / b.expN - b.ctrlSum / b.ctrlN),
      weight: (b.ctrlN * b.expN) / (b.ctrlN + b.expN),
    });
    totalControlSamples += b.ctrlN;
    totalExposedSamples += b.expN;
  }
  if (contrasts.length === 0) {
    return attributionFail('no_stepped_wedge_overlap', metricCheck.metric, 'No overlapping period');
  }

  const totalWeight = contrasts.reduce((acc, c) => acc + c.weight, 0);
  const weightedLift = contrasts.reduce((acc, c) => acc + c.weight * c.diff, 0) / totalWeight;
  const baseVar = (scaleStd * scaleStd) / totalWeight;
  const hetVar =
    contrasts.length > 1
      ? contrasts.reduce((acc, c) => acc + c.weight * (c.diff - weightedLift) ** 2, 0) /
        ((contrasts.length - 1) * totalWeight)
      : 0;
  const standardError = Math.sqrt(Math.max(baseVar, hetVar));
  const ci95Low = weightedLift - Z_95 * standardError;
  const ci95High = weightedLift + Z_95 * standardError;
  const verifiedReward =
    Math.tanh(weightedLift / scaleStd / 2) * (totalWeight / (totalWeight + 10));

  return {
    ok: true,
    mode: 'cohort_stepped_wedge',
    metric: metricCheck.metric,
    horizonDays: input.horizonDays,
    weightedLift: round6(weightedLift),
    standardError: round6(standardError),
    ci95Low: round6(ci95Low),
    ci95High: round6(ci95High),
    overlappingPeriods: contrasts.length,
    totalControlSamples,
    totalExposedSamples,
    verifiedReward: round6(verifiedReward),
    statisticallyPositive: ci95Low > 0,
  };
}

/** Projects an N-of-1 or cohort lift estimate into a compact Moment Radar / PEARL signal. */
export function buildOutcomeCalibrationSignal(
  estimate: NOf1LiftEstimate | CohortSteppedWedgeEstimate
): OutcomeCalibrationSignal {
  const sampleSize =
    estimate.mode === 'n_of_1'
      ? estimate.sampleSize
      : estimate.totalControlSamples + estimate.totalExposedSamples;
  return {
    metric: estimate.metric,
    horizonDays: estimate.horizonDays,
    verifiedReward: estimate.verifiedReward,
    confidenceWeight: round6(sampleSize / (sampleSize + 10)),
    sampleSize,
  };
}

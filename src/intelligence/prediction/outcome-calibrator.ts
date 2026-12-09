/**
 * Closed-Loop Outcome Calibrator for OntologyPredictions.
 *
 * Resolves outcomes (`occurred`, `averted`, `missed`, `dismissed`, `expired`),
 * computes rolling Brier scores (`mean((p - y)^2)`), calibration buckets, and bounded
 * Platt / logistic recalibration clamped strictly inside `(0.01, 0.99)`.
 *
 * Pure domain module: zero Firestore imports, zero raw PII in logs.
 *
 * @module intelligence/prediction/outcome-calibrator
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  PROBABILITY_MAX,
  PROBABILITY_MIN,
  calibrateProbability,
  clampProbability,
  fitPlattOnScored,
  round6,
} from './platt-scaling.js';
import type {
  CalibrationBucket,
  CalibrationObservation,
  CalibrationReport,
  PlattParameters,
  PredictionResolutionOutcome,
  RadarCallerReaction,
  RadarPredictionRecord,
  RadarTerminalStatus,
} from './types.js';

export { PROBABILITY_MAX, PROBABILITY_MIN, calibrateProbability, clampProbability };

const log = createLogger({ module: 'outcome-calibrator' });
const DEFAULT_BUCKET_COUNT = 5;

const OUTCOME_STATUS_MAP: Readonly<Record<PredictionResolutionOutcome, RadarTerminalStatus>> = {
  occurred: 'confirmed',
  averted: 'prevented_by_intervention',
  missed: 'falsified',
  dismissed: 'dismissed_by_user',
  expired: 'expired',
};

const OUTCOME_REALIZED_MAP: Readonly<Record<PredictionResolutionOutcome, number>> = {
  occurred: 1,
  averted: 1,
  missed: 0,
  dismissed: 0,
  expired: 0,
};

export interface ResolvePredictionInput {
  readonly outcome: PredictionResolutionOutcome;
  readonly resolvedAt: string;
  readonly realizedScore?: number;
  readonly evidenceClaimIds?: readonly string[];
  readonly evidenceSessionId?: string | null;
  readonly callerReaction?: RadarCallerReaction;
}

export interface ResolvedPredictionResult {
  readonly prediction: RadarPredictionRecord;
  readonly observation: CalibrationObservation;
}

/**
 * Resolve a prediction into a terminal PR 2.2 status + Brier observation.
 * Forgotten predictions are rejected (`null`) so erased records never pollute calibration.
 */
export function resolvePredictionOutcomeEntry(
  prediction: RadarPredictionRecord,
  input: ResolvePredictionInput
): ResolvedPredictionResult | null {
  if (prediction.forgottenAt !== null) {
    log.debug(
      { predictionId: prediction.id, skipped: 'forgotten' },
      'Skipped forgotten prediction'
    );
    return null;
  }
  const realized =
    input.realizedScore !== undefined && Number.isFinite(input.realizedScore)
      ? Math.max(0, Math.min(1, input.realizedScore))
      : OUTCOME_REALIZED_MAP[input.outcome];
  const predicted = clampProbability(prediction.confidence);
  const diff = predicted - realized;
  const brierError = round6(diff * diff);
  const terminalStatus = OUTCOME_STATUS_MAP[input.outcome];

  const updated: RadarPredictionRecord = {
    ...prediction,
    status: terminalStatus,
    outcome: {
      resolvedAt: input.resolvedAt,
      outcome: terminalStatus,
      realizedScore: round6(realized),
      brierError,
      evidenceClaimIds: input.evidenceClaimIds ?? prediction.evidenceClaimIds,
      evidenceSessionId: input.evidenceSessionId ?? null,
      ...(input.callerReaction !== undefined ? { callerReaction: input.callerReaction } : {}),
    },
    updatedAt: input.resolvedAt,
  };

  const observation: CalibrationObservation = {
    predictionId: prediction.id,
    predictedProbability: predicted,
    outcome: input.outcome,
    realizedScore: round6(realized),
    resolvedAt: input.resolvedAt,
    kind: prediction.kind,
  };

  log.debug(
    { predictionId: prediction.id, outcome: input.outcome, brierError },
    'Resolved prediction outcome'
  );
  return { prediction: updated, observation };
}

export interface BrierOptions {
  readonly windowSize?: number;
  readonly excludeOutcomes?: readonly PredictionResolutionOutcome[];
}

export interface FitPlattOptions extends BrierOptions {
  readonly minSamples?: number;
}

function selectScored(
  observations: readonly CalibrationObservation[],
  options?: BrierOptions
): readonly CalibrationObservation[] {
  const excluded = new Set(options?.excludeOutcomes ?? []);
  const filtered = observations.filter(
    (o) =>
      !excluded.has(o.outcome) &&
      Number.isFinite(o.predictedProbability) &&
      Number.isFinite(o.realizedScore)
  );
  return options?.windowSize !== undefined && options.windowSize > 0
    ? filtered.slice(-options.windowSize)
    : filtered;
}

/** Rolling Brier score `mean((p - y)^2)` across scored observations. Returns `0` when empty. */
export function computeRollingBrierScore(
  observations: readonly CalibrationObservation[],
  options?: BrierOptions
): number {
  const scored = selectScored(observations, options);
  if (scored.length === 0) return 0;
  let sum = 0;
  for (const obs of scored) {
    const diff = obs.predictedProbability - obs.realizedScore;
    sum += diff * diff;
  }
  return round6(sum / scored.length);
}

/** Build equal-width reliability calibration buckets across `[0, 1]`. */
export function buildCalibrationBuckets(
  observations: readonly CalibrationObservation[],
  bucketCount: number = DEFAULT_BUCKET_COUNT
): readonly CalibrationBucket[] {
  const count = Math.max(1, Math.min(20, Math.floor(bucketCount)));
  const buckets = Array.from({ length: count }, () => ({ pSum: 0, ySum: 0, n: 0 }));

  for (const obs of observations) {
    if (!Number.isFinite(obs.predictedProbability) || !Number.isFinite(obs.realizedScore)) continue;
    const p = Math.max(0, Math.min(1, obs.predictedProbability));
    const slot = buckets[Math.min(count - 1, Math.floor(p * count))]!;
    slot.pSum += p;
    slot.ySum += Math.max(0, Math.min(1, obs.realizedScore));
    slot.n += 1;
  }

  return buckets.map((slot, bucketIndex) => {
    const lowerBound = round6(bucketIndex / count);
    const upperBound = round6((bucketIndex + 1) / count);
    if (slot.n === 0) {
      return {
        bucketIndex,
        lowerBound,
        upperBound,
        count: 0,
        meanPredicted: 0,
        empiricalRate: 0,
        gap: 0,
      };
    }
    const meanPredicted = round6(slot.pSum / slot.n);
    const empiricalRate = round6(slot.ySum / slot.n);
    return {
      bucketIndex,
      lowerBound,
      upperBound,
      count: slot.n,
      meanPredicted,
      empiricalRate,
      gap: round6(Math.abs(meanPredicted - empiricalRate)),
    };
  });
}

/** Fit bounded Platt scaling parameters on scored observations. */
export function fitPlattCalibration(
  observations: readonly CalibrationObservation[],
  options?: FitPlattOptions
): PlattParameters {
  return fitPlattOnScored(selectScored(observations, options), options?.minSamples);
}

/** Produce a full calibration report (rolling Brier, reliability buckets, and fitted Platt model). */
export function buildCalibrationReport(
  observations: readonly CalibrationObservation[],
  options?: FitPlattOptions & { readonly bucketCount?: number }
): CalibrationReport {
  const scored = selectScored(observations, options);
  const brierScore = computeRollingBrierScore(scored);
  const buckets = buildCalibrationBuckets(scored, options?.bucketCount);
  const platt = fitPlattOnScored(scored, options?.minSamples);

  log.debug(
    {
      totalObservations: observations.length,
      scoredObservations: scored.length,
      brierBefore: platt.brierBefore,
      brierAfter: platt.brierAfter,
    },
    'Built prediction calibration report'
  );
  return {
    totalObservations: observations.length,
    scoredObservations: scored.length,
    brierScore,
    buckets,
    platt,
  };
}

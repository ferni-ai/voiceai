/**
 * Unit tests for Closed-Loop Outcome Calibrator (`src/intelligence/prediction/outcome-calibrator.ts`):
 * - Resolves all 5 outcomes (`occurred`, `averted`, `missed`, `dismissed`, `expired`)
 * - Rejects forgotten predictions
 * - Computes exact rolling Brier scores (`mean((p - y)^2)`) + calibration buckets
 * - Fits bounded Platt / logistic recalibration that reduces overconfidence and clamps strictly in `(0.01, 0.99)`
 */

import { describe, expect, it } from 'vitest';
import { toOntologyPrediction } from '../../../memory/ontology/index.js';
import {
  buildCalibrationBuckets,
  buildCalibrationReport,
  calibrateProbability,
  computeRollingBrierScore,
  fitPlattCalibration,
  resolvePredictionOutcomeEntry,
  type CalibrationObservation,
  type RadarPredictionRecord,
} from '../index.js';

const NOW = '2026-12-09T15:00:00.000Z';

function makePrediction(overrides: Partial<RadarPredictionRecord> = {}): RadarPredictionRecord {
  return {
    v: 2,
    id: 'pred_0123456789abcdef',
    userId: 'u_sam_rivera',
    kind: 'Anticipation',
    horizon: 'near_term',
    summary: 'Upcoming moment with Mia',
    rationale: 'Active hyperedge enters lead window',
    targetEntityIds: ['ent_sam', 'ent_mia'],
    targetHyperedgeIds: ['he_mia_1'],
    evidenceClaimIds: ['clm_1'],
    causalEdgeIds: [],
    dreamRunId: null,
    confidence: 0.8,
    belief: {
      mean: 0.8,
      variance: 0.04,
      observationCount: 5,
      calibrationBucket: 'corroborated_inferred',
    },
    targetWindow: { startAt: NOW, endAt: '2026-12-12T18:00:00.000Z' },
    intervention: {
      channel: 'proactive_push',
      ownerPersonaId: 'ferni',
      framingHint: 'Gentle anticipation check-in',
      optimalWindow: { startAt: NOW, endAt: '2026-12-12T18:00:00.000Z' },
      urgency: 0.65,
      expectedValue: 0.72,
      requiresFocusClear: true,
    },
    status: 'active',
    outcome: null,
    domain: 'dates',
    sensitivity: 'ordinary',
    createdAt: NOW,
    updatedAt: NOW,
    forgottenAt: null,
    ...overrides,
  };
}

describe('resolvePredictionOutcomeEntry', () => {
  it.each([
    ['occurred', 'confirmed', 1, 0.04],
    ['averted', 'prevented_by_intervention', 1, 0.04],
    ['missed', 'falsified', 0, 0.64],
    ['dismissed', 'dismissed_by_user', 0, 0.64],
    ['expired', 'expired', 0, 0.64],
  ] as const)(
    'resolves %s -> %s with exact Brier error and valid PR 2.2 schema',
    (outcome, expectedStatus, expectedScore, expectedBrier) => {
      const pred = makePrediction({ confidence: 0.8 });
      const resolved = resolvePredictionOutcomeEntry(pred, {
        outcome,
        resolvedAt: '2026-12-12T19:00:00.000Z',
        evidenceSessionId: 'sess_sam_42',
      });
      expect(resolved).not.toBeNull();
      expect(resolved!.prediction.status).toBe(expectedStatus);
      expect(resolved!.prediction.outcome?.realizedScore).toBe(expectedScore);
      expect(resolved!.prediction.outcome?.brierError).toBeCloseTo(expectedBrier, 6);
      expect(resolved!.observation.realizedScore).toBe(expectedScore);

      const { id, ...payload } = resolved!.prediction;
      expect(toOntologyPrediction(id, payload)).not.toBeNull();
    }
  );

  it('rejects forgotten predictions so erased items never pollute calibration', () => {
    const forgotten = makePrediction({ forgottenAt: '2026-12-10T00:00:00.000Z' });
    expect(
      resolvePredictionOutcomeEntry(forgotten, { outcome: 'occurred', resolvedAt: NOW })
    ).toBeNull();
  });
});

describe('computeRollingBrierScore & buildCalibrationBuckets', () => {
  it('computes exact mean((p - y)^2) and supports rolling windowSize', () => {
    const obs: CalibrationObservation[] = [
      {
        predictionId: 'pred_1',
        predictedProbability: 0.9,
        outcome: 'occurred',
        realizedScore: 1,
        resolvedAt: NOW,
      },
      {
        predictionId: 'pred_2',
        predictedProbability: 0.8,
        outcome: 'missed',
        realizedScore: 0,
        resolvedAt: NOW,
      },
      {
        predictionId: 'pred_3',
        predictedProbability: 0.2,
        outcome: 'dismissed',
        realizedScore: 0,
        resolvedAt: NOW,
      },
    ];
    // (0.01 + 0.64 + 0.04) / 3 = 0.23
    expect(computeRollingBrierScore(obs)).toBeCloseTo(0.23, 6);
    // trailing 2: (0.64 + 0.04) / 2 = 0.34
    expect(computeRollingBrierScore(obs, { windowSize: 2 })).toBeCloseTo(0.34, 6);
    expect(computeRollingBrierScore([])).toBe(0);
  });

  it('builds reliability calibration buckets with accurate meanPredicted, empiricalRate, and gap', () => {
    const obs: CalibrationObservation[] = [
      {
        predictionId: 'p1',
        predictedProbability: 0.15,
        outcome: 'missed',
        realizedScore: 0,
        resolvedAt: NOW,
      },
      {
        predictionId: 'p2',
        predictedProbability: 0.85,
        outcome: 'occurred',
        realizedScore: 1,
        resolvedAt: NOW,
      },
      {
        predictionId: 'p3',
        predictedProbability: 0.95,
        outcome: 'missed',
        realizedScore: 0,
        resolvedAt: NOW,
      },
    ];
    const buckets = buildCalibrationBuckets(obs, 5);
    expect(buckets).toHaveLength(5);
    expect(buckets[0]).toMatchObject({
      count: 1,
      meanPredicted: 0.15,
      empiricalRate: 0,
      gap: 0.15,
    });
    expect(buckets[4]).toMatchObject({
      count: 2,
      meanPredicted: 0.9,
      empiricalRate: 0.5,
      gap: 0.4,
    });
  });
});

describe('fitPlattCalibration & calibrateProbability', () => {
  it('reduces overconfidence and strictly improves Brier score on miscalibrated spammy forecasts', () => {
    // 15 overconfident forecasts at p=0.90 where only 3 actually occurred (empirical rate 0.20)
    const obs: CalibrationObservation[] = Array.from({ length: 15 }, (_, i) => ({
      predictionId: `pred_${i}`,
      predictedProbability: 0.9,
      outcome: i < 3 ? 'occurred' : 'missed',
      realizedScore: i < 3 ? 1 : 0,
      resolvedAt: NOW,
    }));

    const report = buildCalibrationReport(obs);
    expect(report.brierScore).toBeCloseTo(0.65, 2);
    expect(report.platt.brierAfter).toBeLessThan(report.platt.brierBefore);
    expect(report.platt.brierAfter).toBeLessThan(0.25);

    const recalibrated = calibrateProbability(0.9, report.platt);
    expect(recalibrated).toBeLessThan(0.5);
    expect(recalibrated).toBeGreaterThan(0.01);
    expect(recalibrated).toBeLessThan(0.99);
  });

  it('always clamps probabilities strictly inside (0.01, 0.99) even for extreme inputs', () => {
    const extremePlatt = { slope: 99, intercept: 99 };
    const negPlatt = { slope: 99, intercept: -99 };
    for (const raw of [-10, 0, 0.0001, 0.5, 0.9999, 1, 50, Number.NaN]) {
      for (const model of [undefined, extremePlatt, negPlatt]) {
        const p = calibrateProbability(raw, model);
        expect(p).toBeGreaterThan(0.01);
        expect(p).toBeLessThan(0.99);
      }
    }
  });

  it('falls back to identity parameters when sample size is below minSamples', () => {
    const tiny: CalibrationObservation[] = [
      {
        predictionId: 'p1',
        predictedProbability: 0.8,
        outcome: 'missed',
        realizedScore: 0,
        resolvedAt: NOW,
      },
    ];
    const platt = fitPlattCalibration(tiny, { minSamples: 5 });
    expect(platt.slope).toBe(1);
    expect(platt.intercept).toBe(0);
    expect(calibrateProbability(0.8, platt)).toBe(0.8);
  });
});

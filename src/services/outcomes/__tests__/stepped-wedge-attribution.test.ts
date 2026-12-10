import { describe, expect, it } from 'vitest';

import {
  ENGAGEMENT_ONLY_PROXY_METRICS,
  VERIFIED_OUTCOME_METRICS,
  buildOutcomeCalibrationSignal,
  estimateCohortSteppedWedgeLift,
  estimateNOf1Lift,
  validateOutcomeMetric,
  type CohortSteppedWedgeEstimate,
  type CohortSteppedWedgeInput,
  type NOf1LiftEstimate,
  type NOf1LiftInput,
  type OutcomeCalibrationSignal,
  type SteppedWedgeClusterPeriod,
} from '../stepped-wedge-attribution.js';

describe('stepped-wedge-attribution', () => {
  it('explicitly rejects all engagement-only proxy metrics with typed engagement_proxy_rejected code', () => {
    const requiredProxies = [
      'session_duration',
      'call_count',
      'retention_streak',
      'message_count',
      ...ENGAGEMENT_ONLY_PROXY_METRICS,
      'Session-Duration',
      '  CALL COUNT ',
    ];
    for (const proxy of requiredProxies) {
      const check = validateOutcomeMetric(proxy);
      expect(check.ok).toBe(false);
      if (!check.ok) {
        expect(check.code).toBe('engagement_proxy_rejected');
      }

      const nOf1 = estimateNOf1Lift({
        metric: proxy,
        horizonDays: 30,
        preObservations: [10, 11, 12],
        postObservations: [20, 21, 22],
      });
      expect(nOf1.ok).toBe(false);
      if (!nOf1.ok) expect(nOf1.code).toBe('engagement_proxy_rejected');

      const cohort = estimateCohortSteppedWedgeLift({
        metric: proxy,
        horizonDays: 90,
        observations: [
          { clusterId: 'c1', period: 1, exposed: false, meanOutcome: 10, sampleSize: 20 },
          { clusterId: 'c2', period: 1, exposed: true, meanOutcome: 15, sampleSize: 20 },
        ],
      });
      expect(cohort.ok).toBe(false);
      if (!cohort.ok) expect(cohort.code).toBe('engagement_proxy_rejected');
    }
  });

  it('rejects unknown and empty metric names cleanly', () => {
    const unknown = validateOutcomeMetric('made_up_kpi');
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.code).toBe('unknown_metric');

    const empty = validateOutcomeMetric('   ');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe('invalid_input');

    for (const metric of VERIFIED_OUTCOME_METRICS) {
      const ok = validateOutcomeMetric(metric);
      expect(ok).toEqual({ ok: true, metric });
    }
  });

  it('computes deterministic N-of-1 lift, direction inversion, and bounded verified reward', () => {
    const input: NOf1LiftInput = {
      metric: 'hrv_rmssd_ms',
      horizonDays: 90,
      preObservations: [42, 44, 43, 45, 41],
      postObservations: [51, 53, 52, 54, 50],
    };
    const res = estimateNOf1Lift(input);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const est: NOf1LiftEstimate = res;
    expect(est.preMean).toBe(43);
    expect(est.postMean).toBe(52);
    expect(est.orientedLift).toBe(9);
    expect(est.statisticallyPositive).toBe(true);
    expect(est.verifiedReward).toBeGreaterThan(0);
    expect(est.verifiedReward).toBeLessThan(1);

    const inverted = estimateNOf1Lift({ ...input, direction: 'lower_is_better' });
    expect(inverted.ok).toBe(true);
    if (!inverted.ok) return;
    expect(inverted.orientedLift).toBe(-9);
    expect(inverted.statisticallyPositive).toBe(false);
    expect(inverted.verifiedReward).toBeLessThan(0);
  });

  it('handles zero-variance N-of-1 observations and rejects NaN, Infinity, and undersampled inputs', () => {
    const constantShift = estimateNOf1Lift({
      metric: 'sleep_duration_hours',
      horizonDays: 30,
      preObservations: [6.5, 6.5, 6.5],
      postObservations: [7.5, 7.5, 7.5],
    });
    expect(constantShift.ok).toBe(true);
    if (constantShift.ok) {
      expect(constantShift.standardError).toBe(0);
      expect(constantShift.effectSizeD).toBe(2);
      expect(constantShift.statisticallyPositive).toBe(true);
    }

    const withNaN = estimateNOf1Lift({
      metric: 'sleep_duration_hours',
      horizonDays: 30,
      preObservations: [6.5, Number.NaN, 6.8],
      postObservations: [7.2, 7.4, 7.5],
    });
    expect(withNaN.ok).toBe(false);
    if (!withNaN.ok) expect(withNaN.code).toBe('invalid_input');

    const withInf = estimateNOf1Lift({
      metric: 'sleep_duration_hours',
      horizonDays: 30,
      preObservations: [6.5, 6.7, 6.8],
      postObservations: [7.2, Number.POSITIVE_INFINITY, 7.5],
    });
    expect(withInf.ok).toBe(false);
    if (!withInf.ok) expect(withInf.code).toBe('invalid_input');

    const tooFew = estimateNOf1Lift({
      metric: 'sleep_duration_hours',
      horizonDays: 30,
      preObservations: [6.5, 6.7],
      postObservations: [7.2, 7.5],
    });
    expect(tooFew.ok).toBe(false);
    if (!tooFew.ok) expect(tooFew.code).toBe('insufficient_samples');
  });

  it('removes secular time trends in cohort stepped-wedge estimation via Mantel-Haenszel period contrasts', () => {
    // True treatment lift is +2.0 in every period while secular baseline rises by +5.0 each period.
    const observations: SteppedWedgeClusterPeriod[] = [
      { clusterId: 'c1', period: 0, exposed: false, meanOutcome: 50, sampleSize: 40 },
      { clusterId: 'c2', period: 0, exposed: false, meanOutcome: 50, sampleSize: 40 },
      { clusterId: 'c1', period: 1, exposed: true, meanOutcome: 57, sampleSize: 40 },
      { clusterId: 'c2', period: 1, exposed: false, meanOutcome: 55, sampleSize: 40 },
      { clusterId: 'c3', period: 1, exposed: false, meanOutcome: 55, sampleSize: 40 },
      { clusterId: 'c1', period: 2, exposed: true, meanOutcome: 62, sampleSize: 40 },
      { clusterId: 'c2', period: 2, exposed: true, meanOutcome: 62, sampleSize: 40 },
      { clusterId: 'c3', period: 2, exposed: false, meanOutcome: 60, sampleSize: 40 },
      { clusterId: 'c1', period: 3, exposed: true, meanOutcome: 67, sampleSize: 40 },
      { clusterId: 'c2', period: 3, exposed: true, meanOutcome: 67, sampleSize: 40 },
      { clusterId: 'c3', period: 3, exposed: true, meanOutcome: 67, sampleSize: 40 },
    ];
    const input: CohortSteppedWedgeInput = {
      metric: 'wellbeing_composite',
      horizonDays: 365,
      observations,
      scaleStd: 1.5,
    };
    const res = estimateCohortSteppedWedgeLift(input);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const est: CohortSteppedWedgeEstimate = res;
    expect(est.overlappingPeriods).toBe(2);
    expect(est.weightedLift).toBeCloseTo(2.0, 5);
    expect(est.statisticallyPositive).toBe(true);
    expect(est.verifiedReward).toBeGreaterThan(0);

    const signal: OutcomeCalibrationSignal = buildOutcomeCalibrationSignal(est);
    expect(signal.metric).toBe('wellbeing_composite');
    expect(signal.horizonDays).toBe(365);
    expect(signal.sampleSize).toBe(240);
    expect(signal.confidenceWeight).toBeCloseTo(240 / 250, 5);
  });

  it('rejects cohort stepped-wedge inputs with no overlapping periods or invalid sample sizes', () => {
    const noOverlap = estimateCohortSteppedWedgeLift({
      metric: 'social_vitality_score',
      horizonDays: 90,
      observations: [
        { clusterId: 'c1', period: 0, exposed: false, meanOutcome: 3.1, sampleSize: 20 },
        { clusterId: 'c1', period: 1, exposed: true, meanOutcome: 3.8, sampleSize: 20 },
      ],
    });
    expect(noOverlap.ok).toBe(false);
    if (!noOverlap.ok) expect(noOverlap.code).toBe('no_stepped_wedge_overlap');

    const negSample = estimateCohortSteppedWedgeLift({
      metric: 'social_vitality_score',
      horizonDays: 90,
      observations: [
        { clusterId: 'c1', period: 1, exposed: false, meanOutcome: 3.1, sampleSize: -5 },
        { clusterId: 'c2', period: 1, exposed: true, meanOutcome: 3.8, sampleSize: 20 },
      ],
    });
    expect(negSample.ok).toBe(false);
    if (!negSample.ok) expect(negSample.code).toBe('invalid_input');

    const badScale = estimateCohortSteppedWedgeLift({
      metric: 'social_vitality_score',
      horizonDays: 90,
      scaleStd: Number.POSITIVE_INFINITY,
      observations: [
        { clusterId: 'c1', period: 1, exposed: false, meanOutcome: 3.1, sampleSize: 20 },
        { clusterId: 'c2', period: 1, exposed: true, meanOutcome: 3.8, sampleSize: 20 },
      ],
    });
    expect(badScale.ok).toBe(false);
    if (!badScale.ok) expect(badScale.code).toBe('invalid_input');
  });
});

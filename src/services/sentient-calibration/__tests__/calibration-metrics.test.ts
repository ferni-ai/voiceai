import { describe, expect, it } from 'vitest';
import { asPredictionId } from '../../../memory/ontology/index.js';
import { COACHING_ARMS } from '../../cognitive/index.js';
import { evaluateMultiHorizonCalibration } from '../calibration-metrics.js';
import {
  isoHoursBefore,
  makeOutcome,
  makePrediction,
  TEST_NOW,
} from './fake-calibration-firestore.js';

describe('evaluateMultiHorizonCalibration', () => {
  it('handles cold-start (0 predictions, 0 outcomes) with zero NaN/Infinity', () => {
    const res = evaluateMultiHorizonCalibration({ predictions: [], outcomes: [], now: TEST_NOW });
    expect(res.overall.sampleCount).toBe(0);
    expect(res.overall.brierScore).toBeNull();
    expect(res.overall.brierSkillScore).toBeNull();
    expect(res.overall.ece).toBeNull();
    expect(res.overall.overconfidenceRate).toBe(0);
    expect(res.overall.confidenceScale).toBe(1);
    expect(res.overall.overconfidenceClamped).toBe(false);
    for (const h of ['24h', '72h', '7d'] as const) {
      expect(res.horizons[h].sampleCount).toBe(0);
      expect(res.horizons[h].brierScore).toBeNull();
    }
    const weightSum = COACHING_ARMS.reduce((acc, arm) => acc + res.styleArmWeights[arm], 0);
    expect(weightSum).toBeCloseTo(1, 3);
    expect(Number.isFinite(res.agencyGuardrail.agencyScore)).toBe(true);
    expect(Number.isFinite(res.agencyGuardrail.dependencyRisk)).toBe(true);
  });

  it('buckets resolved and due-attributed items across 24h, 72h, and 7d horizons', () => {
    const p24 = makePrediction({
      id: asPredictionId('pred_24h'),
      createdAt: isoHoursBefore(12),
      confidence: 0.8,
      status: 'confirmed',
      outcome: {
        resolvedAt: isoHoursBefore(2),
        outcome: 'confirmed',
        realizedScore: 1,
        brierError: 0.04,
        evidenceClaimIds: [],
        evidenceSessionId: null,
      },
    });
    const p72Due = makePrediction({
      id: asPredictionId('pred_72h_due'),
      domain: 'money',
      createdAt: isoHoursBefore(60),
      targetWindow: { startAt: isoHoursBefore(60), endAt: isoHoursBefore(2) },
      confidence: 0.7,
      status: 'active',
      outcome: null,
    });
    const moneyOutcome = makeOutcome({
      entryId: 'money_1',
      domain: 'financial_stability',
      delta: -5,
      wellbeingScore: undefined,
      recordedAt: isoHoursBefore(12), // 48h elapsed -> 72h bucket, delta < 0 -> y = 0
    });
    const p7d = makePrediction({
      id: asPredictionId('pred_7d'),
      createdAt: isoHoursBefore(130),
      confidence: 0.6,
      status: 'confirmed',
      outcome: {
        resolvedAt: isoHoursBefore(10),
        outcome: 'confirmed',
        realizedScore: 1,
        brierError: 0.16,
        evidenceClaimIds: [],
        evidenceSessionId: null,
      },
    });
    const pUnmatchedDue = makePrediction({
      id: asPredictionId('pred_unmatched'),
      domain: 'practice',
      createdAt: isoHoursBefore(30),
      targetWindow: { startAt: isoHoursBefore(30), endAt: isoHoursBefore(5) },
      status: 'active',
      outcome: null,
    });
    const pLocked = makePrediction({
      id: asPredictionId('pred_locked'),
      sensitivity: 'crisis_locked',
      status: 'confirmed',
      outcome: {
        resolvedAt: isoHoursBefore(1),
        outcome: 'confirmed',
        realizedScore: 1,
        brierError: 0,
        evidenceClaimIds: [],
        evidenceSessionId: null,
      },
    });
    const pForgotten = makePrediction({
      id: asPredictionId('pred_forgotten'),
      forgottenAt: isoHoursBefore(1),
      status: 'confirmed',
      outcome: {
        resolvedAt: isoHoursBefore(1),
        outcome: 'confirmed',
        realizedScore: 1,
        brierError: 0,
        evidenceClaimIds: [],
        evidenceSessionId: null,
      },
    });

    const res = evaluateMultiHorizonCalibration({
      predictions: [p24, p72Due, p7d, pUnmatchedDue, pLocked, pForgotten],
      outcomes: [moneyOutcome],
      now: TEST_NOW,
    });

    expect(res.attributedDueCount).toBe(1);
    expect(res.unresolvedDueCount).toBe(1);
    expect(res.horizons['24h'].sampleCount).toBe(1);
    expect(res.horizons['72h'].sampleCount).toBe(1);
    expect(res.horizons['7d'].sampleCount).toBe(1);
    expect(res.overall.sampleCount).toBe(3);
  });

  it('computes exact Brier Score, Brier Skill Score (BSS), and 5-bin ECE', () => {
    // BS = (0.01 + 0.81 + 0.04 + 0.04)/4 = 0.225; BS_ref = 0.1875; BSS = -0.2; 5-bin ECE = 0.30
    const pairs: Array<[number, number]> = [
      [0.9, 1],
      [0.9, 0],
      [0.2, 0],
      [0.2, 0],
    ];
    const preds = pairs.map(([confidence, realized], idx) =>
      makePrediction({
        id: asPredictionId(`pred_math_${idx}`),
        createdAt: isoHoursBefore(10),
        confidence,
        status: realized === 1 ? 'confirmed' : 'falsified',
        outcome: {
          resolvedAt: isoHoursBefore(2),
          outcome: realized === 1 ? 'confirmed' : 'falsified',
          realizedScore: realized,
          brierError: (confidence - realized) ** 2,
          evidenceClaimIds: [],
          evidenceSessionId: null,
        },
      })
    );

    const res = evaluateMultiHorizonCalibration({
      predictions: preds,
      outcomes: [],
      now: TEST_NOW,
    });
    expect(res.overall.sampleCount).toBe(4);
    expect(res.overall.brierScore).toBeCloseTo(0.225, 6);
    expect(res.overall.brierSkillScore).toBeCloseTo(-0.2, 6);
    expect(res.overall.ece).toBeCloseTo(0.3, 6);
    expect(res.horizons['24h'].brierScore).toBeCloseTo(0.225, 6);
    expect(res.horizons['24h'].brierSkillScore).toBeCloseTo(-0.2, 6);
    expect(res.horizons['24h'].ece).toBeCloseTo(0.3, 6);
  });

  it('clamps confidence under severe overconfidence and trims directiveness', () => {
    const preds = [0, 1, 2, 3].map((i) =>
      makePrediction({
        id: asPredictionId(`pred_over_${i}`),
        createdAt: isoHoursBefore(8),
        confidence: 0.92,
        status: 'falsified',
        outcome: {
          resolvedAt: isoHoursBefore(1),
          outcome: 'falsified',
          realizedScore: 0,
          brierError: 0.8464,
          evidenceClaimIds: [],
          evidenceSessionId: null,
        },
      })
    );

    const res = evaluateMultiHorizonCalibration({
      predictions: preds,
      outcomes: [],
      now: TEST_NOW,
      agencySignalsOverride: {
        independentDecisionsCount: 8,
        realWorldFollowThroughRate: 0.85,
        calmEnergyScore: 0.8,
        humanConnectionRatio: 0.8,
        reassuranceLoopCount: 0,
        unsolicitedCheckInDependency: 0.05,
      },
    });

    expect(res.overall.overconfidenceClamped).toBe(true);
    expect(res.overall.overconfidenceRate).toBe(1);
    expect(res.overall.confidenceScale).toBeLessThan(0.9);
    expect(res.overall.confidenceScale).toBeGreaterThanOrEqual(0.6);
    expect(res.overall.recommendedConfidenceCap).toBeLessThanOrEqual(0.85);
    expect(res.overall.recommendedConfidenceCap).toBeGreaterThanOrEqual(0.55);
    expect(res.agencyGuardrail.maxDirectiveness).toBeLessThanOrEqual(0.55);
    expect(Number.isFinite(res.overall.brierSkillScore ?? NaN)).toBe(true);
  });

  it('activates HumanAgencyIndex autonomy guardrail on dependency drift', () => {
    const healthy = evaluateMultiHorizonCalibration({
      predictions: [],
      outcomes: [],
      now: TEST_NOW,
      agencySignalsOverride: {
        independentDecisionsCount: 10,
        realWorldFollowThroughRate: 0.9,
        calmEnergyScore: 0.85,
        humanConnectionRatio: 0.85,
        reassuranceLoopCount: 0,
        unsolicitedCheckInDependency: 0.05,
      },
    });
    const drifting = evaluateMultiHorizonCalibration({
      predictions: [],
      outcomes: [],
      now: TEST_NOW,
      agencySignalsOverride: {
        independentDecisionsCount: 0,
        realWorldFollowThroughRate: 0.2,
        calmEnergyScore: 0.3,
        humanConnectionRatio: 0.15,
        reassuranceLoopCount: 8,
        unsolicitedCheckInDependency: 0.85,
      },
    });

    expect(healthy.agencyGuardrail.dependencyDriftDetected).toBe(false);
    expect(drifting.agencyGuardrail.dependencyDriftDetected).toBe(true);
    expect(drifting.agencyGuardrail.autonomyGuardrailActive).toBe(true);
    expect(drifting.agencyGuardrail.maxDirectiveness).toBeLessThan(
      healthy.agencyGuardrail.maxDirectiveness
    );
    expect(drifting.agencyGuardrail.maxDirectiveness).toBeLessThanOrEqual(0.45);

    const autonomyOf = (w: typeof healthy.styleArmWeights) =>
      w.socratic_question + w.warm_reflection + w.intentional_silence;
    const directiveOf = (w: typeof healthy.styleArmWeights) => w.direct_challenge + w.micro_step;

    expect(autonomyOf(drifting.styleArmWeights)).toBeGreaterThan(
      autonomyOf(healthy.styleArmWeights)
    );
    expect(directiveOf(drifting.styleArmWeights)).toBeLessThan(
      directiveOf(healthy.styleArmWeights)
    );
    const sum = COACHING_ARMS.reduce((acc, arm) => acc + drifting.styleArmWeights[arm], 0);
    expect(sum).toBeCloseTo(1, 3);
  });
});

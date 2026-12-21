import { describe, expect, it } from 'vitest';
import {
  computeBrierError,
  type PredictionOutcome,
  type TerminalPredictionStatus,
} from '../../../memory/ontology/index.js';
import {
  calibrateByDomain,
  computeDomainCalibration,
  shrinkConfidence,
  type CalibratablePrediction,
  type DomainCalibrationMetrics,
} from '../brier-calibration.js';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mkPrediction(
  confidence: number,
  realizedScore: 0 | 1,
  domain?: string
): CalibratablePrediction {
  const status: TerminalPredictionStatus = realizedScore === 1 ? 'confirmed' : 'falsified';
  const outcome: PredictionOutcome = {
    resolvedAt: '2026-12-19T12:00:00.000Z',
    outcome: status,
    realizedScore,
    brierError: computeBrierError(confidence, realizedScore),
    evidenceClaimIds: [],
    evidenceSessionId: null,
  };
  return { confidence, domain, outcome };
}

describe('brier-calibration exact math & 200-trial Monte Carlo over OntologyPrediction', () => {
  it('computes exact Brier, BSS, and 5-bin ECE for calibrated, overconfident, severe, and cold-start cohorts', () => {
    const perfectPreds: CalibratablePrediction[] = [
      ...Array.from({ length: 9 }, () => mkPrediction(0.9, 1, 'career')),
      mkPrediction(0.9, 0, 'career'),
      mkPrediction(0.1, 1, 'career'),
      ...Array.from({ length: 9 }, () => mkPrediction(0.1, 0, 'career')),
    ];
    const perfect: DomainCalibrationMetrics = computeDomainCalibration(perfectPreds, {
      domain: 'career',
    });
    expect(perfect).toMatchObject({
      brierScore: 0.09,
      climatologyBrier: 0.25,
      brierSkillScore: 0.64,
      ece: 0,
      overconfidenceBias: 0,
      epistemicPosture: 'grounded_confident',
      evidenceStatus: 'calibrated',
    });

    const overconfPreds: CalibratablePrediction[] = [
      ...Array.from({ length: 10 }, () => mkPrediction(0.9, 1, 'finance')),
      ...Array.from({ length: 10 }, () => mkPrediction(0.9, 0, 'finance')),
    ];
    const overconf = computeDomainCalibration(overconfPreds, { domain: 'finance' });
    expect(overconf).toMatchObject({
      brierScore: 0.41,
      climatologyBrier: 0.25,
      brierSkillScore: -0.64,
      ece: 0.4,
      overconfidenceBias: 0.4,
      epistemicPosture: 'humble_inquiry',
    });
    expect(shrinkConfidence(0.92, overconf)).toBeLessThanOrEqual(overconf.confidenceCap);

    const cold = computeDomainCalibration([], { domain: 'health' });
    expect(cold).toMatchObject({
      sampleCount: 0,
      evidenceStatus: 'insufficient_evidence',
      epistemicPosture: 'calibrated_tentative',
    });
    expect(cold.confidenceCap).toBeLessThanOrEqual(0.65);
    expect([cold.brierScore, cold.brierSkillScore, cold.ece].every(Number.isFinite)).toBe(true);
    expect(shrinkConfidence(0.95, cold)).toBeLessThanOrEqual(0.65);

    const severe = computeDomainCalibration(
      Array.from({ length: 10 }, () => mkPrediction(0.95, 0, 'severe')),
      { domain: 'severe' }
    );
    expect(severe.epistemicPosture).toBe('humble_inquiry');
    expect(severe.confidenceCap).toBeGreaterThanOrEqual(0.5);
    const highShrunk = shrinkConfidence(0.95, severe);
    const lowShrunk = shrinkConfidence(0.1, severe);
    expect(highShrunk).toBeGreaterThan(0);
    expect(highShrunk).toBeLessThanOrEqual(severe.confidenceCap);
    expect(lowShrunk).toBeGreaterThan(0);
    expect(lowShrunk).toBeLessThanOrEqual(severe.confidenceCap);
    expect(shrinkConfidence(0.95, { ...severe, confidenceCap: 0.4 })).toBeLessThanOrEqual(0.4);

    const grouped = calibrateByDomain([
      mkPrediction(1, 1, 'AllOne'),
      mkPrediction(1, 1, 'AllOne'),
      { confidence: 0.8, domain: 'AllOne', outcome: null },
    ]);
    expect(grouped.allone?.sampleCount).toBe(2);
    expect(Number.isFinite(grouped.allone?.brierSkillScore)).toBe(true);
  });

  it('proves over 200 Monte Carlo trials that calibrated forecasts hit BSS > 0.25 & ECE < 0.08 while overconfident forecasts trigger humble_inquiry', () => {
    const rand = mulberry32(20261219);
    const calPreds: CalibratablePrediction[] = [];
    const overPreds: CalibratablePrediction[] = [];
    for (let i = 0; i < 200; i += 1) {
      const trueP = rand() < 0.5 ? 0.1 + 0.15 * rand() : 0.75 + 0.15 * rand();
      const y: 0 | 1 = rand() < trueP ? 1 : 0;
      calPreds.push(mkPrediction(trueP, y, 'habits'));
      overPreds.push(mkPrediction(Math.min(0.98, trueP + 0.3), y, 'habits'));
    }
    const cal = computeDomainCalibration(calPreds, { domain: 'habits' });
    const over = computeDomainCalibration(overPreds, { domain: 'habits' });
    expect(cal.brierSkillScore).toBeGreaterThan(0.25);
    expect(cal.ece).toBeLessThan(0.08);
    expect(cal.epistemicPosture).toBe('grounded_confident');
    expect(over.epistemicPosture).toBe('humble_inquiry');
    expect(over.overconfidenceBias).toBeGreaterThan(0.12);
    expect(over.shrinkageFactor).toBeLessThan(cal.shrinkageFactor);
    expect(shrinkConfidence(0.9, over)).toBeLessThan(shrinkConfidence(0.9, cal));
  });
});

import { describe, expect, it } from 'vitest';
import {
  calibrateByDomain,
  computeDomainCalibration,
  shrinkConfidence,
  type CalibrationOutcomePair,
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

describe('brier-calibration exact math & 200-trial Monte Carlo verification', () => {
  it('computes exact Brier, BSS, and 5-bin ECE for calibrated, overconfident, severe, and cold-start cohorts', () => {
    const perfectPairs: CalibrationOutcomePair[] = [
      ...Array.from({ length: 9 }, () => ({ predictedProb: 0.9, realizedOutcome: 1 as const })),
      { predictedProb: 0.9, realizedOutcome: 0 },
      { predictedProb: 0.1, realizedOutcome: 1 },
      ...Array.from({ length: 9 }, () => ({ predictedProb: 0.1, realizedOutcome: 0 as const })),
    ];
    const perfect: DomainCalibrationMetrics = computeDomainCalibration(perfectPairs, {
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

    const overconfPairs: CalibrationOutcomePair[] = [
      ...Array.from({ length: 10 }, () => ({ predictedProb: 0.9, realizedOutcome: 1 as const })),
      ...Array.from({ length: 10 }, () => ({ predictedProb: 0.9, realizedOutcome: 0 as const })),
    ];
    const overconf = computeDomainCalibration(overconfPairs, { domain: 'finance' });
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
      Array.from({ length: 10 }, () => ({ predictedProb: 0.95, realizedOutcome: 0 as const })),
      { domain: 'severe' }
    );
    expect(severe.epistemicPosture).toBe('humble_inquiry');
    expect(severe.confidenceCap).toBeGreaterThanOrEqual(0.5);
    const highShrunk = shrinkConfidence(0.95, severe);
    const lowShrunk = shrinkConfidence(0.1, severe);
    expect(highShrunk).toBeGreaterThan(0);
    expect(highShrunk).toBeLessThanOrEqual(severe.confidenceCap);
    expect(highShrunk).toBeLessThanOrEqual(1);
    expect(lowShrunk).toBeGreaterThan(0);
    expect(lowShrunk).toBeLessThanOrEqual(severe.confidenceCap);
    expect(lowShrunk).toBeLessThanOrEqual(1);
    expect(shrinkConfidence(0.95, { ...severe, confidenceCap: 0.4 })).toBeLessThanOrEqual(0.4);

    const grouped = calibrateByDomain([
      { predictedProb: 1, realizedOutcome: 1, domain: 'AllOne' },
      { predictedProb: 1, realizedOutcome: 1, domain: 'AllOne' },
    ]);
    expect(Number.isFinite(grouped.allone?.brierSkillScore)).toBe(true);
  });

  it('proves over 200 Monte Carlo trials that calibrated forecasts hit BSS > 0.25 & ECE < 0.08 while overconfident forecasts trigger humble_inquiry', () => {
    const rand = mulberry32(20261219);
    const calPairs: CalibrationOutcomePair[] = [];
    const overPairs: CalibrationOutcomePair[] = [];
    for (let i = 0; i < 200; i += 1) {
      const trueP = rand() < 0.5 ? 0.1 + 0.15 * rand() : 0.75 + 0.15 * rand();
      const y: 0 | 1 = rand() < trueP ? 1 : 0;
      calPairs.push({ predictedProb: trueP, realizedOutcome: y });
      overPairs.push({ predictedProb: Math.min(0.98, trueP + 0.3), realizedOutcome: y });
    }
    const cal = computeDomainCalibration(calPairs, { domain: 'habits' });
    const over = computeDomainCalibration(overPairs, { domain: 'habits' });
    expect(cal.brierSkillScore).toBeGreaterThan(0.25);
    expect(cal.ece).toBeLessThan(0.08);
    expect(cal.epistemicPosture).toBe('grounded_confident');
    expect(over.epistemicPosture).toBe('humble_inquiry');
    expect(over.overconfidenceBias).toBeGreaterThan(0.12);
    expect(over.shrinkageFactor).toBeLessThan(cal.shrinkageFactor);
    expect(shrinkConfidence(0.9, over)).toBeLessThan(shrinkConfidence(0.9, cal));
  });
});

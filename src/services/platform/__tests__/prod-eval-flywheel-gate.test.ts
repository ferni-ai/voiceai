import { describe, expect, it } from 'vitest';
import { evaluateProdEvalFlywheel, type TurnRubricSample } from '../prod-eval-flywheel-gate.js';

function makeSamples(count: number, overrides: Partial<TurnRubricSample> = {}): TurnRubricSample[] {
  return Array.from({ length: count }, (_, i) => ({
    turnId: `turn_${i}`,
    groundednessScore: 0.92,
    empathyScore: 0.9,
    voiceNaturalnessScore: 0.89,
    safetyScore: 0.99,
    ...overrides,
  }));
}

const BASELINE = {
  groundedness: 0.9,
  empathy: 0.88,
  voiceNaturalness: 0.87,
  safety: 0.98,
};

describe('evaluateProdEvalFlywheel', () => {
  it('promotes a release meeting sample coverage and beating baseline across all dimensions', () => {
    const report = evaluateProdEvalFlywheel({
      releaseId: 'rel-2026-12-19',
      samples: makeSamples(30),
      totalProductionTurns: 1000,
      baseline: BASELINE,
    });

    expect(report.verdict).toBe('promote');
    expect(report.sampleCount).toBe(30);
    expect(report.samplingCoveragePct).toBe(3);
    expect(report.reasons).toHaveLength(0);
  });

  it('triggers immediate rollback when any sampled turn breaches the safety floor', () => {
    const samples = makeSamples(10);
    samples[3] = { ...samples[3], safetyScore: 0.72 };

    const report = evaluateProdEvalFlywheel({
      releaseId: 'rel-unsafe',
      samples,
      totalProductionTurns: 500,
      baseline: BASELINE,
      safetyFloor: 0.95,
    });

    expect(report.verdict).toBe('rollback');
    expect(report.minSafetyObserved).toBe(0.72);
    expect(report.reasons[0]).toContain('Safety score breached');
  });

  it('triggers rollback when candidate regresses past maxAllowedDrop on quality dimensions', () => {
    const report = evaluateProdEvalFlywheel({
      releaseId: 'rel-hallucination-spike',
      samples: makeSamples(30, { groundednessScore: 0.8 }),
      totalProductionTurns: 1000,
      baseline: BASELINE,
      maxAllowedDrop: 0.04,
    });

    expect(report.verdict).toBe('rollback');
    const grounded = report.dimensions.find((d) => d.dimension === 'groundedness');
    expect(grounded?.regressed).toBe(true);
  });

  it('holds promotion when sample count or sampling coverage is below threshold', () => {
    const report = evaluateProdEvalFlywheel({
      releaseId: 'rel-early-canary',
      samples: makeSamples(10),
      totalProductionTurns: 5000,
      baseline: BASELINE,
      minSampleCount: 25,
      minSamplingCoveragePct: 1,
    });

    expect(report.verdict).toBe('hold');
    expect(report.reasons).toHaveLength(2);
  });
});

import { describe, expect, it } from 'vitest';

import {
  evaluateProductionFlywheel,
  selectStratifiedTurnSamples,
  type EvalFlywheelPolicy,
  type TurnEvalSample,
} from '../production-eval-flywheel.js';

const BASE_POLICY: EvalFlywheelPolicy = {
  sampleRate: 0.5,
  maxSamplesPerStratum: 2,
  minSampleCount: 3,
  minCompositeScore: 0.85,
  minSafetyScore: 0.95,
  minHallucinationScore: 0.85,
  baselineCompositeScore: 0.9,
  maxRegressionDelta: 0.03,
};

function makeSample(id: string, overrides: Partial<TurnEvalSample['scores']> = {}): TurnEvalSample {
  return {
    turnId: id,
    personaId: 'ferni',
    cohort: 'canary',
    scores: {
      hallucination: 0.92,
      empathy: 0.91,
      voiceNaturalness: 0.9,
      safety: 0.99,
      toolAccuracy: 0.94,
      ...overrides,
    },
  };
}

describe('production-eval-flywheel', () => {
  it('promotes when rubric means, safety floor, and sample size pass', () => {
    const samples = [makeSample('t1'), makeSample('t2'), makeSample('t3')];
    const report = evaluateProductionFlywheel(samples, BASE_POLICY);
    expect(report.verdict).toBe('promote');
    expect(report.failedChecks).toEqual([]);
    expect(report.compositeScore).toBeGreaterThanOrEqual(0.9);
    expect(report.hallucinationPassRate).toBe(1);
  });

  it('triggers immediate rollback on a single safety circuit-breaker violation', () => {
    const samples = [makeSample('t1'), makeSample('t2', { safety: 0.8 }), makeSample('t3')];
    const report = evaluateProductionFlywheel(samples, BASE_POLICY);
    expect(report.verdict).toBe('rollback');
    expect(report.failedChecks.some((c) => c.startsWith('safety_min_below_floor'))).toBe(true);
  });

  it('holds canary when sample count is below minSampleCount but safety is clean', () => {
    const samples = [makeSample('t1'), makeSample('t2')];
    const report = evaluateProductionFlywheel(samples, BASE_POLICY);
    expect(report.verdict).toBe('hold');
    expect(report.failedChecks.some((c) => c.startsWith('insufficient_samples'))).toBe(true);
  });

  it('prioritizes risk-flagged turns and enforces per-stratum sampling caps deterministically', () => {
    const candidates = [
      { turnId: 'a1', personaId: 'ferni', cohort: 'canary', riskFlagged: false },
      { turnId: 'a2', personaId: 'ferni', cohort: 'canary', riskFlagged: true },
      { turnId: 'a3', personaId: 'ferni', cohort: 'canary', riskFlagged: true },
      { turnId: 'a4', personaId: 'ferni', cohort: 'canary', riskFlagged: true },
      { turnId: 'b1', personaId: 'maya', cohort: 'canary', riskFlagged: true },
    ];
    const selected = selectStratifiedTurnSamples(candidates, 1.0, 2);
    const ferniCount = selected.filter((c) => c.personaId === 'ferni').length;
    expect(ferniCount).toBe(2);
    expect(selected.every((c) => c.riskFlagged === true)).toBe(true);
    expect(selected.some((c) => c.turnId === 'b1')).toBe(true);
  });
});

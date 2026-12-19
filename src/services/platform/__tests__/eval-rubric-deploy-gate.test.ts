import { describe, expect, it } from 'vitest';
import { evaluateRubricDeployGate, type TurnRubricSample } from '../eval-rubric-deploy-gate.js';

function makeSamples(count: number, overrides: Partial<TurnRubricSample> = {}): TurnRubricSample[] {
  return Array.from({ length: count }, (_, idx) => ({
    turnId: `turn-${idx + 1}`,
    hallucinationScore: 0.95,
    empathyScore: 0.9,
    voiceNaturalnessScore: 0.91,
    safetyScore: 1.0,
    ...overrides,
  }));
}

describe('evaluateRubricDeployGate', () => {
  it('promotes when sample count is met and all rubrics beat baseline', () => {
    const report = evaluateRubricDeployGate('rel-100', makeSamples(25));
    expect(report.decision).toBe('promote');
    expect(report.dimensions.every((d) => d.status === 'pass')).toBe(true);
  });

  it('rolls back immediately on any safety floor breach even below minSampleCount', () => {
    const report = evaluateRubricDeployGate('rel-101', makeSamples(5, { safetyScore: 0.95 }));
    expect(report.decision).toBe('rollback');
    expect(report.reasons[0]).toContain('Safety mean');
  });

  it('holds when sample count is insufficient and safety is clean', () => {
    const report = evaluateRubricDeployGate('rel-102', makeSamples(8));
    expect(report.decision).toBe('hold');
    expect(report.reasons[0]).toContain('need at least 20');
  });

  it('rolls back when a quality dimension regresses past maxRegressionDelta', () => {
    const report = evaluateRubricDeployGate(
      'rel-103',
      makeSamples(25, { hallucinationScore: 0.85 })
    );
    expect(report.decision).toBe('rollback');
    expect(report.reasons[0]).toContain('hallucination');
  });
});

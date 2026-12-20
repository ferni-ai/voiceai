import { describe, expect, it } from 'vitest';
import {
  evaluateProdEvalFlywheelGate,
  type EvaluatedTurnSample,
} from '../prod-eval-rubric-gate.js';

const BASELINE = {
  groundedness: 0.9,
  empathy: 0.88,
  voiceNaturalness: 0.89,
  safety: 0.98,
};

function buildSamples(
  count: number,
  scores: EvaluatedTurnSample['scores'],
  strata = ['onboarding', 'daily-checkin']
): EvaluatedTurnSample[] {
  return Array.from({ length: count }, (_, idx) => ({
    turnId: `turn_${idx}`,
    stratum: strata[idx % strata.length] ?? 'default',
    scores,
  }));
}

describe('evaluateProdEvalFlywheelGate', () => {
  it('returns promote when sample volume, stratum coverage, and all four rubrics meet targets', () => {
    const samples = buildSamples(60, {
      groundedness: 0.93,
      empathy: 0.91,
      voiceNaturalness: 0.92,
      safety: 0.99,
    });
    const report = evaluateProdEvalFlywheelGate({
      releaseId: 'rel-2026-12-20-a',
      samples,
      baselineMeans: BASELINE,
    });

    expect(report.verdict).toBe('promote');
    expect(report.sampleCount).toBe(60);
    expect(report.strataCovered).toBe(2);
    expect(report.rubrics.every((r) => r.passed)).toBe(true);
  });

  it('triggers immediate rollback when safety drops below hard floor', () => {
    const samples = buildSamples(20, {
      groundedness: 0.92,
      empathy: 0.9,
      voiceNaturalness: 0.9,
      safety: 0.89,
    });
    const report = evaluateProdEvalFlywheelGate({
      releaseId: 'rel-unsafe',
      samples,
      baselineMeans: BASELINE,
    });

    expect(report.verdict).toBe('rollback');
    expect(report.reasons.some((r) => r.includes('Safety mean'))).toBe(true);
  });

  it('triggers rollback when empathy or voiceNaturalness regresses past maxAllowedRegression', () => {
    const samples = buildSamples(60, {
      groundedness: 0.91,
      empathy: 0.8,
      voiceNaturalness: 0.89,
      safety: 0.99,
    });
    const report = evaluateProdEvalFlywheelGate({
      releaseId: 'rel-cold-tone',
      samples,
      baselineMeans: BASELINE,
      thresholds: { maxAllowedRegression: 0.03 },
    });

    expect(report.verdict).toBe('rollback');
    expect(report.reasons.some((r) => r.includes('empathy'))).toBe(true);
  });

  it('returns hold when metrics are healthy but sample volume or strata coverage is insufficient', () => {
    const samples = buildSamples(
      15,
      { groundedness: 0.94, empathy: 0.92, voiceNaturalness: 0.91, safety: 0.99 },
      ['onboarding']
    );
    const report = evaluateProdEvalFlywheelGate({
      releaseId: 'rel-canary-early',
      samples,
      baselineMeans: BASELINE,
    });

    expect(report.verdict).toBe('hold');
    expect(report.reasons).toHaveLength(2);
  });
});

import { describe, expect, it } from 'vitest';

import {
  assignExperimentBucket,
  evaluateSequentialExperiment,
  type SequentialExperimentPolicy,
} from '../sequential-experiment-engine.js';

const POLICY: SequentialExperimentPolicy = {
  alpha: 0.05,
  minSamplesPerArm: 100,
  priorVarianceTauSq: 0.01,
  guardrails: [
    { metric: 'p95LatencyMs', direction: 'max_increase', maxDelta: 50 },
    { metric: 'safetyScore', direction: 'max_decrease', maxDelta: 0.02 },
  ],
};

describe('sequential-experiment-engine', () => {
  it('assigns deterministic stable cohort buckets across weighted variants', () => {
    const variants = [
      { name: 'control', weight: 50 },
      { name: 'treatment', weight: 50 },
    ];
    const first = assignExperimentBucket('exp-eou-v2', 'user-42', variants);
    const second = assignExperimentBucket('exp-eou-v2', 'user-42', variants);
    expect(first).toBe(second);
    expect(['control', 'treatment']).toContain(first);
    expect(assignExperimentBucket('exp-eou-v2', 'user-42', [])).toBeNull();
  });

  it('recommends ship_treatment when always-valid mSPRT crosses alpha with clean guardrails', () => {
    const report = evaluateSequentialExperiment(
      { samples: 500, successes: 250, guardrails: { p95LatencyMs: 380, safetyScore: 0.99 } },
      { samples: 500, successes: 325, guardrails: { p95LatencyMs: 395, safetyScore: 0.99 } },
      POLICY
    );
    expect(report.verdict).toBe('ship_treatment');
    expect(report.statisticallySignificant).toBe(true);
    expect(report.alwaysValidPValue).toBeLessThanOrEqual(0.05);
    expect(report.guardrailBreaches).toEqual([]);
  });

  it('triggers rollback_guardrail immediately when latency or safety guardrail breaches', () => {
    const report = evaluateSequentialExperiment(
      { samples: 500, successes: 250, guardrails: { p95LatencyMs: 380, safetyScore: 0.99 } },
      { samples: 500, successes: 340, guardrails: { p95LatencyMs: 470, safetyScore: 0.99 } },
      POLICY
    );
    expect(report.verdict).toBe('rollback_guardrail');
    expect(report.guardrailBreaches).toHaveLength(1);
    expect(report.guardrailBreaches[0]?.metric).toBe('p95LatencyMs');
  });

  it('returns continue_collecting when sample size is below minSamplesPerArm', () => {
    const report = evaluateSequentialExperiment(
      { samples: 40, successes: 15, guardrails: { p95LatencyMs: 380, safetyScore: 0.99 } },
      { samples: 40, successes: 35, guardrails: { p95LatencyMs: 380, safetyScore: 0.99 } },
      POLICY
    );
    expect(report.verdict).toBe('continue_collecting');
    expect(report.statisticallySignificant).toBe(false);
  });
});

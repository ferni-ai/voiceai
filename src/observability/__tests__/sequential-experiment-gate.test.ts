import { describe, expect, it } from 'vitest';
import { evaluateSequentialExperimentGate } from '../sequential-experiment-gate.js';

describe('evaluateSequentialExperimentGate', () => {
  it('returns ship when always-valid mSPRT crosses alpha with positive CI and healthy guardrails', () => {
    const result = evaluateSequentialExperimentGate({
      experimentId: 'exp-kv-cache-v2',
      control: { samples: 1200, mean: 0.42, variance: 0.24 },
      treatment: { samples: 1200, mean: 0.51, variance: 0.25 },
      alpha: 0.05,
      guardrails: [
        { name: 'ttfa_p95_ms', controlValue: 410, treatmentValue: 420, maxAllowedDelta: 30 },
        { name: 'error_rate', controlValue: 0.004, treatmentValue: 0.005, maxAllowedDelta: 0.005 },
      ],
    });

    expect(result.decision).toBe('ship');
    expect(result.guardrailsPassed).toBe(true);
    expect(result.alwaysValidPValue).toBeLessThanOrEqual(0.05);
    expect(result.alwaysValidCi.lower).toBeGreaterThan(0);
    expect(result.lift).toBeCloseTo(0.09, 3);
  });

  it('triggers immediate rollback on guardrail breach even when primary metric improves', () => {
    const result = evaluateSequentialExperimentGate({
      experimentId: 'exp-heavy-reranker',
      control: { samples: 1500, mean: 0.5, variance: 0.25 },
      treatment: { samples: 1500, mean: 0.62, variance: 0.23 },
      guardrails: [
        {
          name: 'ttfa_p95_ms',
          controlValue: 380,
          treatmentValue: 590,
          maxAllowedDelta: 50,
          hardCeiling: 500,
        },
      ],
    });

    expect(result.decision).toBe('rollback');
    expect(result.guardrailsPassed).toBe(false);
    expect(result.guardrailChecks[0]?.passed).toBe(false);
    expect(result.rationale).toContain('ttfa_p95_ms');
  });

  it('returns keep_running when evidence is underpowered or below minSamplesPerArm', () => {
    const result = evaluateSequentialExperimentGate({
      experimentId: 'exp-prosody-tweak',
      control: { samples: 60, mean: 0.5, variance: 0.25 },
      treatment: { samples: 60, mean: 0.52, variance: 0.25 },
      minSamplesPerArm: 200,
    });

    expect(result.decision).toBe('keep_running');
    expect(result.alwaysValidPValue).toBeGreaterThan(0.05);
  });

  it('returns inconclusive_cap_reached when maxSamplesPerArm is hit without significance', () => {
    const result = evaluateSequentialExperimentGate({
      experimentId: 'exp-flat-copy',
      control: { samples: 5000, mean: 0.5, variance: 0.25 },
      treatment: { samples: 5000, mean: 0.502, variance: 0.25 },
      maxSamplesPerArm: 5000,
    });

    expect(result.decision).toBe('inconclusive_cap_reached');
    expect(result.guardrailsPassed).toBe(true);
  });
});

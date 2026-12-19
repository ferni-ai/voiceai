import { describe, expect, it } from 'vitest';
import { evaluateSequentialExperiment } from '../sequential-guardrails.js';

describe('evaluateSequentialExperiment', () => {
  it('rolls back immediately on any safety or audio QoE guardrail breach even below min samples', () => {
    const res = evaluateSequentialExperiment({
      experimentId: 'exp-eou-v2',
      control: { samples: 25, mean: 0.72, variance: 0.05 },
      treatment: { samples: 25, mean: 0.85, variance: 0.05 },
      guardrails: {
        audioMos: 3.1,
        g2gP95Ms: 920,
        unsafeSpeculationRate: 0.01,
      },
    });

    expect(res.decision).toBe('rollback_guardrail');
    expect(res.guardrailBreaches.length).toBe(3);
  });

  it('promotes treatment when mSPRT anytime p-value <= alpha with positive lift and clean guardrails', () => {
    const res = evaluateSequentialExperiment({
      experimentId: 'exp-kv-budget',
      control: { samples: 400, mean: 0.62, variance: 0.04 },
      treatment: { samples: 400, mean: 0.74, variance: 0.04 },
      guardrails: {
        audioMos: 4.25,
        g2gP95Ms: 410,
        errorRate: 0.002,
        unsafeSpeculationRate: 0,
      },
    });

    expect(res.decision).toBe('promote');
    expect(res.anytimePValue).toBeLessThanOrEqual(0.05);
    expect(res.relativeLift).toBeGreaterThan(0.15);
  });

  it('returns continue below sample floor and stop_futility when maxSamples reached with zero lift', () => {
    const early = evaluateSequentialExperiment({
      experimentId: 'exp-early',
      control: { samples: 40, mean: 0.5, variance: 0.05 },
      treatment: { samples: 40, mean: 0.55, variance: 0.05 },
    });
    expect(early.decision).toBe('continue');

    const futile = evaluateSequentialExperiment({
      experimentId: 'exp-futile',
      control: { samples: 5000, mean: 0.5, variance: 0.05 },
      treatment: { samples: 5000, mean: 0.501, variance: 0.05 },
    });
    expect(futile.decision).toBe('stop_futility');
  });
});

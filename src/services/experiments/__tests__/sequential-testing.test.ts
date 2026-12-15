import { describe, expect, it } from 'vitest';

import {
  evaluateSequentialExperiment,
  sequentialGuardrailsEnabled,
} from '../sequential-testing.js';

describe('sequential-testing (mSPRT + guardrails)', () => {
  it('defaults off when SEQUENTIAL_EXPERIMENT_GUARDRAILS is unset', () => {
    expect(sequentialGuardrailsEnabled({})).toBe(false);
    expect(sequentialGuardrailsEnabled({ SEQUENTIAL_EXPERIMENT_GUARDRAILS: 'on' })).toBe(true);
  });

  it('graduates a genuine positive lift with always-valid mSPRT p-value <= 0.05', () => {
    const result = evaluateSequentialExperiment({
      control: { id: 'control', trials: 500, conversions: 100 },
      treatment: { id: 'treatment', trials: 500, conversions: 165 },
      alpha: 0.05,
      minTrialsPerArm: 100,
    });

    expect(result.decision).toBe('ship_treatment');
    expect(result.alwaysValidPValue).toBeLessThanOrEqual(0.05);
    expect(result.relativeLift).toBeCloseTo(0.65, 2);
    expect(result.breachedGuardrails).toEqual([]);
  });

  it('does not falsely graduate under null effect across repeated sequential peeks', () => {
    for (const trials of [50, 100, 250, 500, 1000]) {
      const result = evaluateSequentialExperiment({
        control: { id: 'control', trials, conversions: Math.round(trials * 0.2) },
        treatment: { id: 'treatment', trials, conversions: Math.round(trials * 0.205) },
        alpha: 0.05,
      });
      expect(result.decision).toBe('continue');
      expect(result.alwaysValidPValue).toBeGreaterThan(0.05);
    }
  });

  it('immediately halts rollout when a guardrail metric regresses past cap even with winning lift', () => {
    const result = evaluateSequentialExperiment({
      control: { id: 'control', trials: 600, conversions: 120 },
      treatment: { id: 'treatment', trials: 600, conversions: 210 },
      guardrails: [
        {
          name: 'p95_turn_latency_ms',
          direction: 'higher_is_worse',
          controlMean: 420,
          treatmentMean: 510,
          maxDegradationRatio: 0.1,
          sampleSize: 600,
        },
        {
          name: 'perceptual_mos',
          direction: 'lower_is_worse',
          controlMean: 4.2,
          treatmentMean: 3.7,
          maxDegradationRatio: 0.05,
          sampleSize: 600,
        },
      ],
    });

    expect(result.decision).toBe('halt_guardrail');
    expect(result.breachedGuardrails).toEqual(['p95_turn_latency_ms', 'perceptual_mos']);
  });
});

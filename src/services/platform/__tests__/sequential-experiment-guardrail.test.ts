import { describe, expect, it } from 'vitest';
import {
  evaluateSequentialExperiment,
  type ExperimentArmStats,
} from '../sequential-experiment-guardrail.js';

describe('evaluateSequentialExperiment', () => {
  const baselineControl: ExperimentArmStats = {
    exposures: 500,
    conversions: 200,
    p95LatencyMs: 380,
    meanUtmosScore: 4.3,
    errorRate: 0.005,
    safetyIncidentRate: 0.0001,
  };

  it('halts immediately when any latency, MOS, or safety guardrail is breached', () => {
    const regressedTreatment: ExperimentArmStats = {
      exposures: 500,
      conversions: 260,
      p95LatencyMs: 460,
      meanUtmosScore: 4.05,
      errorRate: 0.005,
      safetyIncidentRate: 0.0001,
    };

    const result = evaluateSequentialExperiment(
      'exp-voice-v2',
      baselineControl,
      regressedTreatment
    );
    expect(result.decision).toBe('auto_halt_guardrail');
    expect(result.guardrailBreaches).toContain('LATENCY_P95_GUARDRAIL_BREACHED');
    expect(result.guardrailBreaches).toContain('PERCEPTUAL_MOS_GUARDRAIL_BREACHED');
  });

  it('auto-ships when treatment crosses the upper SPRT boundary with clean guardrails', () => {
    const winningTreatment: ExperimentArmStats = {
      exposures: 1000,
      conversions: 470,
      p95LatencyMs: 375,
      meanUtmosScore: 4.35,
      errorRate: 0.004,
      safetyIncidentRate: 0.0001,
    };

    const result = evaluateSequentialExperiment('exp-kv-cache', baselineControl, winningTreatment);
    expect(result.decision).toBe('auto_ship');
    expect(result.logLikelihoodRatio).toBeGreaterThanOrEqual(result.upperBoundary);
    expect(result.guardrailBreaches).toEqual([]);
  });

  it('rejects treatment when evidence crosses the lower SPRT boundary', () => {
    const flatTreatment: ExperimentArmStats = {
      exposures: 1200,
      conversions: 450,
      p95LatencyMs: 380,
      meanUtmosScore: 4.3,
      errorRate: 0.005,
      safetyIncidentRate: 0.0001,
    };

    const result = evaluateSequentialExperiment('exp-flat', baselineControl, flatTreatment);
    expect(result.decision).toBe('reject_no_lift');
    expect(result.logLikelihoodRatio).toBeLessThanOrEqual(result.lowerBoundary);
  });

  it('continues collecting when sample size is below minimum exposures per arm', () => {
    const earlyTreatment: ExperimentArmStats = {
      exposures: 40,
      conversions: 28,
      p95LatencyMs: 380,
      meanUtmosScore: 4.3,
      errorRate: 0.005,
      safetyIncidentRate: 0.0001,
    };

    const result = evaluateSequentialExperiment('exp-early', baselineControl, earlyTreatment);
    expect(result.decision).toBe('continue_collecting');
  });
});

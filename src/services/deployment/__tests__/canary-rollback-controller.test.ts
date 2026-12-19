import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CANARY_GATE_POLICY,
  evaluateCanaryGate,
  type CanaryHealthSnapshot,
} from '../canary-rollback-controller.js';

const HEALTHY_SNAPSHOT: CanaryHealthSnapshot = {
  releaseId: 'ferni-2026.12.19-rc1',
  canaryTrafficPct: 10,
  elapsedMinutes: 25,
  errorRatePct: 0.4,
  baselineErrorRatePct: 0.35,
  audioQoe: {
    sampleCount: 250,
    meanMos: 4.35,
    rtpPacketLossPct: 0.4,
    p95GlassToGlassMs: 420,
  },
  evalFlywheel: {
    sampleCount: 180,
    safetyPassRate: 1.0,
    empathyScore: 0.91,
    hallucinationRate: 0.008,
    voiceNaturalnessScore: 0.89,
  },
  sequentialGuardrails: {
    breachedMetrics: [],
    minAlphaSpentPValue: 0.42,
  },
};

describe('canary-rollback-controller', () => {
  it('promotes a healthy soaked canary to the next traffic ladder rung', () => {
    const decision = evaluateCanaryGate(HEALTHY_SNAPSHOT, DEFAULT_CANARY_GATE_POLICY);
    expect(decision.action).toBe('promote');
    expect(decision.nextTrafficPct).toBe(25);
    expect(decision.healthScore).toBe(1);
    expect(decision.findings).toEqual([]);
  });

  it('triggers immediate rollback on safety, mSPRT guardrail, or audio MOS regression', () => {
    const degraded: CanaryHealthSnapshot = {
      ...HEALTHY_SNAPSHOT,
      audioQoe: { ...HEALTHY_SNAPSHOT.audioQoe, meanMos: 3.1, p95GlassToGlassMs: 980 },
      sequentialGuardrails: {
        breachedMetrics: ['turn_p95_ms'],
        minAlphaSpentPValue: 0.002,
      },
    };
    const decision = evaluateCanaryGate(degraded);
    expect(decision.action).toBe('rollback');
    expect(decision.nextTrafficPct).toBe(0);
    expect(decision.findings.map((f) => f.signal)).toContain('msprt_guardrail');
    expect(decision.findings.map((f) => f.signal)).toContain('audio_mos');
  });

  it('holds promotion when sample count or soak time is insufficient', () => {
    const early: CanaryHealthSnapshot = {
      ...HEALTHY_SNAPSHOT,
      elapsedMinutes: 5,
      audioQoe: { ...HEALTHY_SNAPSHOT.audioQoe, sampleCount: 30 },
    };
    const decision = evaluateCanaryGate(early);
    expect(decision.action).toBe('hold');
    expect(decision.nextTrafficPct).toBe(10);
  });
});

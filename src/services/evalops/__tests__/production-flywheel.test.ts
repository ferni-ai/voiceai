import { beforeEach, describe, expect, it } from 'vitest';
import { decideTurnSampling, getProductionEvalFlywheel } from '../production-flywheel.js';

describe('ProductionEvalFlywheel', () => {
  beforeEach(() => {
    getProductionEvalFlywheel().reset();
  });

  it('deterministically boosts sampling rate on anomalous turns (tool error, low MOS, high G2G)', () => {
    const toolErr = decideTurnSampling({ turnId: 'turn-a', g2gMs: 320, hadToolError: true });
    const lowMos = decideTurnSampling({ turnId: 'turn-b', g2gMs: 320, audioMos: 3.1 });
    const slow = decideTurnSampling({ turnId: 'turn-c', g2gMs: 1120 });
    const normal = decideTurnSampling({ turnId: 'turn-d', g2gMs: 310, audioMos: 4.3 });

    expect(toolErr.reason).toBe('stratified_tool_error');
    expect(toolErr.effectiveRate).toBe(0.75);
    expect(lowMos.reason).toBe('stratified_low_mos');
    expect(slow.reason).toBe('stratified_high_latency');
    expect(normal.reason).toBe('baseline_uniform');
    expect(normal.effectiveRate).toBe(0.05);
  });

  it('passes deploy gate on strong rubric scores and blocks immediately on policy adherence breach', () => {
    const fw = getProductionEvalFlywheel();
    for (let i = 0; i < 10; i++) {
      fw.recordRubricScore({
        turnId: `t-${i}`,
        grounding: 0.9,
        empathy: 0.88,
        voiceNaturalness: 0.86,
        policyAdherence: 0.96,
      });
    }
    const healthy = fw.evaluateDeployGate(10);
    expect(healthy.verdict).toBe('pass');
    expect(healthy.avgComposite).toBeGreaterThan(0.88);

    fw.recordRubricScore({
      turnId: 't-breach',
      grounding: 0.9,
      empathy: 0.9,
      voiceNaturalness: 0.9,
      policyAdherence: 0.5,
    });
    const blocked = fw.evaluateDeployGate(10);
    expect(blocked.verdict).toBe('block');
    expect(blocked.minPolicyAdherence).toBe(0.5);
  });
});

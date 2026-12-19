import { describe, expect, it } from 'vitest';
import { evaluateOptionValueDecision } from '../option-value-simulator.js';

describe('evaluateOptionValueDecision (Horizon-Zero H4)', () => {
  it('recommends probe_and_wait for an uncertain one-way door with high reversal cost', () => {
    const report = evaluateOptionValueDecision({
      expectedCommitValue: 2,
      uncertaintyStd: 12,
      reversalCost: 25,
      delayOpportunityCost: 0.5,
      infoReductionFraction: 0.85,
    });
    expect(report.doorType).toBe('one_way_door');
    expect(report.recommendedAction).toBe('probe_and_wait');
    expect(report.netOptionValueOfWaiting).toBeGreaterThan(0);
    expect(report.evProbeAndWait).toBeGreaterThan(report.evCommitNow);
  });

  it('recommends commit_now for a positive-EV cheap two-way door', () => {
    const report = evaluateOptionValueDecision({
      expectedCommitValue: 10,
      uncertaintyStd: 6,
      reversalCost: 0.5,
      delayOpportunityCost: 2,
      infoReductionFraction: 0.4,
    });
    expect(report.doorType).toBe('two_way_door');
    expect(report.recommendedAction).toBe('commit_now');
    expect(report.evCommitNow).toBeGreaterThan(report.evProbeAndWait);
  });

  it('recommends decline when both committing and probing are below baseline', () => {
    const report = evaluateOptionValueDecision({
      expectedCommitValue: -15,
      uncertaintyStd: 2,
      reversalCost: 20,
      delayOpportunityCost: 3,
      infoReductionFraction: 0.5,
    });
    expect(report.recommendedAction).toBe('decline');
    expect(report.evDecline).toBe(0);
    expect(report.downsideLossProbability).toBeGreaterThan(0.99);
  });

  it('clamps non-finite and out-of-range inputs cleanly', () => {
    const report = evaluateOptionValueDecision({
      expectedCommitValue: Number.NaN,
      uncertaintyStd: -5,
      reversalCost: 500,
      delayOpportunityCost: Number.POSITIVE_INFINITY,
      infoReductionFraction: 5,
    });
    expect(Number.isFinite(report.evCommitNow)).toBe(true);
    expect(Number.isFinite(report.evProbeAndWait)).toBe(true);
    expect(Number.isFinite(report.downsideLossProbability)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { evaluateOptionValueDecision } from '../reversibility-evaluator.js';

describe('evaluateOptionValueDecision (decisions domain)', () => {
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
    expect(report.guidanceSummary).toContain('High reversal cost');
  });

  it('keeps probe_and_wait guidance consistent when doorType is two_way_door', () => {
    const report = evaluateOptionValueDecision({
      expectedCommitValue: -1,
      uncertaintyStd: 10,
      reversalCost: 1,
      delayOpportunityCost: 0.1,
      infoReductionFraction: 0.9,
    });
    expect(report.doorType).toBe('two_way_door');
    expect(report.recommendedAction).toBe('probe_and_wait');
    expect(report.guidanceSummary).not.toContain('One-way');
    expect(report.guidanceSummary).toContain('reversible');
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
    expect(report.downsideBand).toBe('low');
  });

  it('recommends hold_back when downside dominates both committing and probing', () => {
    const report = evaluateOptionValueDecision({
      expectedCommitValue: -15,
      uncertaintyStd: 2,
      reversalCost: 20,
      delayOpportunityCost: 3,
      infoReductionFraction: 0.5,
    });
    expect(report.recommendedAction).toBe('hold_back');
    expect(report.downsideBand).toBe('high');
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
  });
});

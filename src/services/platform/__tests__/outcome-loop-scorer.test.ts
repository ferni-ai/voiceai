import { describe, expect, it } from 'vitest';
import { scoreOutcomeLoops } from '../outcome-loop-scorer.js';

describe('scoreOutcomeLoops', () => {
  it('promotes an arm whose Wilson 95% lower bound beats baseline + min uplift', () => {
    const report = scoreOutcomeLoops({
      arms: [
        {
          armId: 'evening-habit-checkin',
          triggerType: 'checkin',
          deliveredCount: 200,
          positiveOutcomeCount: 120,
          optOutOrDismissCount: 6,
          baselineOutcomeRate: 0.4,
        },
      ],
    });

    expect(report.promotedCount).toBe(1);
    expect(report.arms[0]?.decision).toBe('promote');
    expect(report.arms[0]?.wilsonLowerBound).toBeGreaterThan(0.5);
  });

  it('suppresses an arm that breaches the opt-out/fatigue guardrail', () => {
    const report = scoreOutcomeLoops({
      maxOptOutRate: 0.12,
      arms: [
        {
          armId: 'aggressive-nudge',
          triggerType: 'memory-nudge',
          deliveredCount: 50,
          positiveOutcomeCount: 30,
          optOutOrDismissCount: 10,
          baselineOutcomeRate: 0.35,
        },
      ],
    });

    expect(report.suppressedCount).toBe(1);
    expect(report.arms[0]?.decision).toBe('suppress');
  });

  it('holds small-sample arms to prevent premature promotion', () => {
    const report = scoreOutcomeLoops({
      minSampleSize: 40,
      arms: [
        {
          armId: 'new-followthrough-arm',
          triggerType: 'follow-through',
          deliveredCount: 12,
          positiveOutcomeCount: 11,
          optOutOrDismissCount: 0,
          baselineOutcomeRate: 0.3,
        },
      ],
    });

    expect(report.heldCount).toBe(1);
    expect(report.arms[0]?.decision).toBe('hold');
  });

  it('throttles arms that underperform baseline once sample threshold is met', () => {
    const report = scoreOutcomeLoops({
      arms: [
        {
          armId: 'stale-reminder-arm',
          triggerType: 'reminder',
          deliveredCount: 100,
          positiveOutcomeCount: 20,
          optOutOrDismissCount: 4,
          baselineOutcomeRate: 0.35,
        },
      ],
    });

    expect(report.throttledCount).toBe(1);
    expect(report.arms[0]?.decision).toBe('throttle');
    expect(report.meanUplift).toBeLessThan(0);
  });
});

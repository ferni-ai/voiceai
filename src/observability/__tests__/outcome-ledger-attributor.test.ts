import { describe, expect, it } from 'vitest';
import {
  attributeBehavioralOutcomes,
  type InterventionOutcomeRecord,
} from '../outcome-ledger-attributor.js';

function makeRecords(
  counts: Record<InterventionOutcomeRecord['outcome'], number>,
  channel: InterventionOutcomeRecord['channel'] = 'voice_checkin'
): InterventionOutcomeRecord[] {
  const out: InterventionOutcomeRecord[] = [];
  let idx = 0;
  for (const [outcome, count] of Object.entries(counts)) {
    for (let i = 0; i < count; i += 1) {
      idx += 1;
      out.push({
        interventionId: `int_${idx}`,
        channel,
        outcome: outcome as InterventionOutcomeRecord['outcome'],
        helpfulnessScore: outcome === 'completed' ? 0.9 : 0.4,
        hoursToOutcome: outcome === 'completed' ? 4 : 24,
      });
    }
  }
  return out;
}

describe('attributeBehavioralOutcomes', () => {
  it('recommends scale_up when uplift exceeds targetUplift with low regret and sufficient samples', () => {
    const records = [
      ...makeRecords({ completed: 16, partial: 4, missed: 4, declined: 1 }, 'voice_checkin'),
      ...makeRecords({ completed: 4, partial: 0, missed: 1, declined: 0 }, 'proactive_memory'),
    ];
    const report = attributeBehavioralOutcomes({
      policyId: 'micro-checkin-v2',
      records,
      baselineCompletionRate: 0.5,
    });

    expect(report.action).toBe('scale_up');
    expect(report.uplift).toBeGreaterThanOrEqual(0.08);
    expect(report.regretRate).toBeLessThanOrEqual(0.15);
    expect(report.channels).toHaveLength(2);
    expect(report.medianHoursToOutcome).toBe(4);
  });

  it('triggers immediate pause when declined/regret rate exceeds maxRegretRate', () => {
    const records = makeRecords({ completed: 6, partial: 0, missed: 2, declined: 4 });
    const report = attributeBehavioralOutcomes({
      policyId: 'aggressive-nudge',
      records,
      baselineCompletionRate: 0.4,
      maxRegretRate: 0.15,
    });

    expect(report.action).toBe('pause');
    expect(report.regretRate).toBeCloseTo(0.3333, 3);
  });

  it('recommends throttle when intervention underperforms baseline completion rate', () => {
    const records = makeRecords({ completed: 6, partial: 2, missed: 16, declined: 1 });
    const report = attributeBehavioralOutcomes({
      policyId: 'untimely-briefing',
      records,
      baselineCompletionRate: 0.55,
    });

    expect(report.action).toBe('throttle');
    expect(report.uplift).toBeLessThan(0);
  });

  it('returns maintain while gathering samples below minSampleSize', () => {
    const records = makeRecords({ completed: 8, partial: 1, missed: 1, declined: 0 });
    const report = attributeBehavioralOutcomes({
      policyId: 'early-canary',
      records,
      baselineCompletionRate: 0.5,
      minSampleSize: 25,
    });

    expect(report.action).toBe('maintain');
    expect(report.rationale).toContain('10/25');
  });
});

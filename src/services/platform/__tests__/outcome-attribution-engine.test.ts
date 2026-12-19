import { describe, expect, it } from 'vitest';
import {
  attributeBehavioralOutcomes,
  type BehavioralOutcomeEvent,
  type InterventionEvent,
} from '../outcome-attribution-engine.js';

const HOUR_MS = 60 * 60 * 1000;

describe('attributeBehavioralOutcomes', () => {
  it('promotes high-uplift categories with strong follow-through inside the attribution window', () => {
    const interventions: InterventionEvent[] = [
      { id: 'i1', category: 'sleep_winddown', channel: 'voice_checkin', deliveredAtMs: 0 },
      {
        id: 'i2',
        category: 'sleep_winddown',
        channel: 'voice_checkin',
        deliveredAtMs: 24 * HOUR_MS,
      },
      {
        id: 'i3',
        category: 'sleep_winddown',
        channel: 'voice_checkin',
        deliveredAtMs: 48 * HOUR_MS,
      },
    ];
    const outcomes: BehavioralOutcomeEvent[] = [
      {
        id: 'o1',
        category: 'sleep_winddown',
        observedAtMs: 2 * HOUR_MS,
        completed: true,
        upliftScore: 0.6,
      },
      {
        id: 'o2',
        category: 'sleep_winddown',
        observedAtMs: 26 * HOUR_MS,
        completed: true,
        upliftScore: 0.5,
      },
      {
        id: 'o3',
        category: 'sleep_winddown',
        observedAtMs: 50 * HOUR_MS,
        completed: true,
        upliftScore: 0.55,
      },
    ];

    const report = attributeBehavioralOutcomes(interventions, outcomes);
    expect(report.promotedCategories).toEqual(['sleep_winddown']);
    expect(report.suppressedCategories).toEqual([]);
    expect(report.attributedOutcomeCount).toBe(3);
    expect(report.overallWeightedUplift).toBeGreaterThan(0.4);
  });

  it('suppresses noisy categories with negative or near-zero uplift and low completion', () => {
    const interventions: InterventionEvent[] = [
      { id: 'n1', category: 'generic_tip', channel: 'push_prompt', deliveredAtMs: 0 },
      { id: 'n2', category: 'generic_tip', channel: 'push_prompt', deliveredAtMs: 12 * HOUR_MS },
      { id: 'n3', category: 'generic_tip', channel: 'push_prompt', deliveredAtMs: 24 * HOUR_MS },
    ];
    const outcomes: BehavioralOutcomeEvent[] = [
      {
        id: 'x1',
        category: 'generic_tip',
        observedAtMs: 2 * HOUR_MS,
        completed: false,
        upliftScore: -0.1,
      },
      {
        id: 'x2',
        category: 'generic_tip',
        observedAtMs: 14 * HOUR_MS,
        completed: false,
        upliftScore: 0.02,
      },
    ];

    const report = attributeBehavioralOutcomes(interventions, outcomes);
    expect(report.suppressedCategories).toEqual(['generic_tip']);
    expect(report.promotedCategories).toEqual([]);
  });

  it('ignores outcomes that occurred before delivery or outside the attribution window', () => {
    const interventions: InterventionEvent[] = [
      { id: 'i1', category: 'morning_walk', channel: 'sms_nudge', deliveredAtMs: 100 * HOUR_MS },
    ];
    const outcomes: BehavioralOutcomeEvent[] = [
      {
        id: 'early',
        category: 'morning_walk',
        observedAtMs: 90 * HOUR_MS,
        completed: true,
        upliftScore: 0.8,
      },
      {
        id: 'late',
        category: 'morning_walk',
        observedAtMs: 250 * HOUR_MS,
        completed: true,
        upliftScore: 0.8,
      },
    ];

    const report = attributeBehavioralOutcomes(interventions, outcomes);
    expect(report.attributedOutcomeCount).toBe(0);
    expect(report.categories[0]?.action).toBe('insufficient_data');
  });
});

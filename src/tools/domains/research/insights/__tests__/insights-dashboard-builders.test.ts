/**
 * Rows for the proactive scan and insights dashboard report builders.
 *
 * Both builders are pure: they take plain budget/goal/trigger snapshots and an injected `now`,
 * and return the report text the tools speak. Each row pins one line of that text, so a
 * dropped finding, a wrong count or a moved threshold turns a row red.
 */

import { describe, expect, it } from 'vitest';

import {
  buildInsightsDashboardReport,
  buildProactiveScanReport,
} from '../insights-dashboard-builders.js';

const DAY = 1000 * 60 * 60 * 24;
// Local noon on the 10th, so getDate() is 10 in any time zone and no DST change is near.
const NOW = new Date(2026, 11, 10, 12, 0, 0);
const inDays = (n: number): Date => new Date(NOW.getTime() + n * DAY);

type ScanParams = Parameters<typeof buildProactiveScanReport>[0];
type DashParams = Parameters<typeof buildInsightsDashboardReport>[0];

const scan = (over: Partial<ScanParams> = {}): string =>
  buildProactiveScanReport({
    scanDepth: 'standard',
    budget: undefined,
    goals: [],
    recentTriggers: [],
    now: NOW,
    ...over,
  });

const dashboard = (over: Partial<DashParams> = {}): string =>
  buildInsightsDashboardReport({
    includeRecommendations: false,
    budget: undefined,
    goals: [],
    triggers: [],
    now: NOW,
    ...over,
  });

const triggers = (...emotions: string[]): Array<{ emotion: string }> =>
  emotions.map((emotion) => ({ emotion }));

describe('buildProactiveScanReport', () => {
  it('reports all clear when nothing is found', () => {
    const out = scan({ scanDepth: 'quick' });
    expect(out).toContain('🔭 **PROACTIVE INSIGHT SCAN** (quick)');
    expect(out).toContain('**Status:** All clear!');
    expect(out).not.toContain('Found ');
  });

  it('names a goal past 90% as almost complete, with its percentage', () => {
    const out = scan({ goals: [{ name: 'Trip', currentAmount: 95, targetAmount: 100 }] });
    expect(out).toContain('📌 **GOOD TO KNOW:**');
    expect(out).toContain('**Trip Almost Complete!**');
    expect(out).toContain("You're 95% of the way to your goal!");
    expect(out).toContain('Found 1 insights worth mentioning.');
  });

  it('does not call a finished or a 90% goal almost complete', () => {
    const out = scan({
      goals: [
        { name: 'Done', currentAmount: 100, targetAmount: 100 },
        { name: 'Ninety', currentAmount: 90, targetAmount: 100 },
      ],
    });
    expect(out).not.toContain('Almost Complete');
  });

  it('warns about a deadline 10 days out on a goal under 80%', () => {
    const out = scan({
      goals: [{ name: 'Trip', currentAmount: 50, targetAmount: 100, deadline: inDays(10) }],
    });
    expect(out).toContain('🚨 **HIGH PRIORITY:**');
    expect(out).toContain('**Trip Deadline Approaching**');
    expect(out).toContain('10 days left but only 50% complete');
  });

  it('warns at exactly 14 days left and not at 15', () => {
    const at14 = scan({
      goals: [{ name: 'Trip', currentAmount: 10, targetAmount: 100, deadline: inDays(14) }],
    });
    const at15 = scan({
      goals: [{ name: 'Trip', currentAmount: 10, targetAmount: 100, deadline: inDays(15) }],
    });
    expect(at14).toContain('14 days left but only 10% complete');
    expect(at15).not.toContain('Deadline Approaching');
  });

  it('reads an ISO string deadline the same as a Date', () => {
    const out = scan({
      goals: [
        { name: 'Trip', currentAmount: 50, targetAmount: 100, deadline: inDays(3).toISOString() },
      ],
    });
    expect(out).toContain('3 days left but only 50% complete');
  });

  it('does not warn about a deadline once the goal is at 80%', () => {
    const out = scan({
      goals: [{ name: 'Trip', currentAmount: 80, targetAmount: 100, deadline: inDays(5) }],
    });
    expect(out).not.toContain('Deadline Approaching');
  });

  it('counts each trigger once when naming the dominant emotion', () => {
    const out = scan({ recentTriggers: triggers('stress', 'stress', 'stress', 'bored') });
    expect(out).toContain('⚠️ **WORTH WATCHING:**');
    expect(out).toContain('"stress" appears 3 times in recent spending triggers');
    expect(out).toContain('→ *Address the underlying stress rather than the spending*');
  });

  it('finds no pattern when no emotion appears 3 times', () => {
    const out = scan({ recentTriggers: triggers('stress', 'stress', 'bored') });
    expect(out).not.toContain('Emotional Spending Pattern');
    expect(out).toContain('All clear!');
  });

  it('lists over-limit categories and flags a spending pace ahead of the month', () => {
    const out = scan({
      budget: {
        spent: 600,
        monthlyLimit: 1000,
        categories: [
          { name: 'Dining', spent: 200, limit: 100 },
          { name: 'Rent', spent: 300, limit: 300 },
        ],
      },
    });
    expect(out).toContain('1 categories are over budget: Dining');
    expect(out).toContain("You've used 60% of your budget but we're only 33% through the month");
  });

  it('orders high, then medium, then low priority, and says the high items need attention', () => {
    const out = scan({
      goals: [
        { name: 'Trip', currentAmount: 50, targetAmount: 100, deadline: inDays(2) },
        { name: 'Car', currentAmount: 95, targetAmount: 100 },
      ],
      recentTriggers: triggers('stress', 'stress', 'stress'),
    });
    const high = out.indexOf('🚨 **HIGH PRIORITY:**');
    const medium = out.indexOf('⚠️ **WORTH WATCHING:**');
    const low = out.indexOf('📌 **GOOD TO KNOW:**');
    expect(high).toBeGreaterThan(-1);
    expect(medium).toBeGreaterThan(high);
    expect(low).toBeGreaterThan(medium);
    expect(out).toContain(
      'Found 3 insights worth mentioning. The high-priority items need attention soon.'
    );
  });
});

describe('buildInsightsDashboardReport', () => {
  it('shows each empty section when there is no data', () => {
    const out = dashboard();
    expect(out).toContain('Status: ⚪ No budget data');
    expect(out).toContain('Status: ⚪ No active goals');
    expect(out).toContain('Status: ⚪ No behavioral data yet');
    expect(out).toContain('• Insufficient data for cross-domain analysis');
    expect(out).not.toContain("PETER'S RECOMMENDATIONS");
  });

  it('prints one line per goal with its status icon and percentage', () => {
    const out = dashboard({
      goals: [
        { name: 'Trip', currentAmount: 50, targetAmount: 100 },
        { name: 'Car', currentAmount: 100, targetAmount: 100 },
        { name: 'House', currentAmount: 10, targetAmount: 100 },
      ],
    });
    expect(out).toContain('Active Goals: 3\n🟡 Trip: 50%\n✅ Car: 100%\n🔴 House: 10%\n');
  });

  it('counts each trigger once in the top triggers', () => {
    const out = dashboard({ triggers: triggers('stress', 'bored', 'stress') });
    expect(out).toContain('Triggers Logged: 3');
    expect(out).toContain('Top Triggers: stress (2), bored (1)\n');
  });

  it('shows budget status and the over-budget category count', () => {
    const out = dashboard({
      budget: {
        spent: 850,
        monthlyLimit: 1000,
        categories: [
          { name: 'Dining', spent: 200, limit: 100 },
          { name: 'Rent', spent: 300, limit: 300 },
        ],
      },
    });
    expect(out).toContain('Status: 🟡 85% of monthly budget used');
    expect(out).toContain('Categories: 2 tracked');
    expect(out).toContain('⚠️ 1 categories over budget');
  });

  it('prints each cross-domain insight it finds', () => {
    const out = dashboard({
      budget: { spent: 950, monthlyLimit: 1000, categories: [] },
      goals: [{ name: 'Savings', currentAmount: 10, targetAmount: 100 }],
      triggers: triggers('stress', 'stress', 'bored', 'lonely'),
    });
    expect(out).toContain(
      '• Spending patterns show emotional correlation - triggers are affecting budget\n'
    );
    expect(out).toContain('• High spending may be impacting savings goal progress\n');
    expect(out).not.toContain('Insufficient data');
  });

  it('adds the recommendations section only when asked', () => {
    const out = dashboard({ includeRecommendations: true });
    expect(out).toContain("💡 **PETER'S RECOMMENDATIONS**");
    expect(out).toContain('3. Schedule a weekly 5-minute review');
  });
});

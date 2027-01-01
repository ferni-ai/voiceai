import { describe, expect, it } from 'vitest';
import {
  buildProactiveDiscoveries,
  formatInsightBriefingForPrompt,
} from '../insight-briefing-formatter.js';
import { deriveTeamStatusInsights } from '../insight-scanners.js';
import { normalizePersonaId, type TeamStatusSummary } from '../insight-types.js';
import { deriveSuperhumanInsights } from '../superhuman-insight-scanners.js';

type SuperhumanInputs = Parameters<typeof deriveSuperhumanInsights>[0];
type CommitmentInput = NonNullable<SuperhumanInputs['commitments']>[number];
type BurnoutInput = NonNullable<SuperhumanInputs['burnout']>;

function makeStatus(overrides: Partial<TeamStatusSummary> = {}): TeamStatusSummary {
  return {
    habitHealth: {
      activeHabits: 2,
      totalStreakDays: 10,
      keystoneActive: true,
      atRiskCount: 0,
    },
    goalStatus: {
      activeGoals: 2,
      nearingCompletion: 1,
      totalSaved: 4500,
    },
    financialHealth: {
      hasBudget: true,
      budgetUsedPercent: 45,
      savingsOnTrack: true,
      recentStressTriggers: 0,
    },
    ...overrides,
  };
}

function makeCommitment(summary: string, followUpAfter = Number.MAX_SAFE_INTEGER): CommitmentInput {
  return {
    summary,
    status: 'active',
    followUpAfter,
  };
}

describe('cross-persona insight scanners and formatter', () => {
  it('derives balanced team insights including keystone celebration, streak milestone, and overall wellness', () => {
    const insights = deriveTeamStatusInsights(makeStatus());
    const categories = insights.map((i) => i.category);
    expect(categories).toContain('savings-encouragement');
    expect(categories).toContain('keystone-celebration');
    expect(categories).toContain('streak-milestone');
    expect(categories).toContain('transition-reflection');
    expect(categories).toContain('overall-wellness');
    expect(categories).not.toContain('stress-spending-pattern');
  });

  it('derives stress spending, budget warning, and at-risk habit alerts when thresholds trip', () => {
    const insights = deriveTeamStatusInsights(
      makeStatus({
        habitHealth: { activeHabits: 1, totalStreakDays: 1, keystoneActive: false, atRiskCount: 2 },
        financialHealth: {
          hasBudget: true,
          budgetUsedPercent: 88,
          savingsOnTrack: false,
          recentStressTriggers: 3,
        },
      })
    );
    const categories = insights.map((i) => i.category);
    expect(categories).toContain('stress-spending-pattern');
    expect(categories).toContain('budget-awareness');
    expect(categories).toContain('habit-support-needed');
    expect(categories).not.toContain('overall-wellness');
  });

  it('derives superhuman insights for overdue commitments, critical burnout, dormant dreams, and high-importance dates', () => {
    const now = 1_700_000_000_000;
    const burnout: BurnoutInput = {
      risk: 'critical',
      factors: [
        {
          factor: 'late-night sessions',
          weight: 0.9,
          description: 'Frequent 1am voice calls',
        },
      ],
    };

    const insights = deriveSuperhumanInsights(
      {
        commitments: [
          makeCommitment('Call mom on Sunday', now - 10_000),
          makeCommitment('Book dentist'),
          makeCommitment('File taxes'),
        ],
        burnout,
        dormantDreams: [{ dreamTitle: 'Write a novel' }],
        upcomingDates: [
          { date: { name: 'Anniversary', month: 6, day: 15, importance: 0.95 }, daysUntil: 5 },
        ],
      },
      now
    );

    const categories = insights.map((i) => i.category);
    expect(categories).toEqual([
      'commitment-followup',
      'commitment-load',
      'burnout-warning',
      'dormant-dream',
      'upcoming-date',
    ]);
  });

  it('formats handoff briefings and normalizes legacy persona identifiers cleanly', () => {
    const status = makeStatus();
    const discoveries = buildProactiveDiscoveries(status, []);
    const prompt = formatInsightBriefingForPrompt({
      incomingInsights: [
        {
          id: 'i1',
          source: 'peter',
          target: 'maya',
          priority: 'high',
          content: 'Budget looks great',
          category: 'budget',
          createdAt: 1,
          expiresAt: 2,
          proactive: true,
          oneTime: true,
        },
      ],
      teamStatus: status,
      proactiveDiscoveries: discoveries,
      proactiveNotes: [],
    });

    expect(prompt).toContain('[CROSS-TEAM BRIEFING]');
    expect(prompt).toContain('⚡ [peter]: Budget looks great');
    expect(prompt).toContain('Keystone habit driving momentum');
    expect(normalizePersonaId('maya-santos')).toBe('maya');
    expect(normalizePersonaId('unknown-persona')).toBe('ferni');
  });
});

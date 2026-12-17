import { describe, expect, it } from 'vitest';
import {
  recordCoachingMoveOutcome,
  renderStrategistBrief,
  runSubconsciousStrategist,
  selectCoachingStance,
  type AdaptiveCoachProfile,
} from '../index.js';

describe('SubconsciousStrategist', () => {
  it('synthesizes avoidance loops, sleep patterns, and wins while honoring forgotten topics', async () => {
    const brief = await runSubconsciousStrategist({
      userId: 'u-coach',
      recentSummaries: [
        {
          date: '2026-12-01',
          topics: ['career change', 'ex-partner'],
          mood: 'stressed',
          note: 'dreading Mondays',
        },
        { date: '2026-12-08', topics: ['career change'], mood: 'overwhelmed', note: 'still stuck' },
      ],
      commitments: [
        {
          summary: 'Send resume to two startups',
          status: 'deferred',
          deferCount: 3,
          topic: 'career',
        },
        {
          summary: 'Call ex-partner about lease',
          status: 'deferred',
          deferCount: 4,
          topic: 'ex-partner',
        },
        { summary: 'Morning walk 3x', status: 'completed' },
        { summary: 'No phone in bed', status: 'completed' },
      ],
      sleepHoursLast3Nights: [5.0, 5.2, 7.1],
      forgottenTopics: ['ex-partner'],
    });

    expect(brief.source).toBe('deterministic');
    expect(brief.hypotheses.length).toBeGreaterThan(0);
    expect(brief.hypotheses.length).toBeLessThanOrEqual(2);
    const rendered = renderStrategistBrief(brief);
    expect(rendered).not.toContain('ex-partner');
    expect(rendered).not.toMatch(/[—–]|\.\.\.|…/);
    expect(rendered.length).toBeLessThanOrEqual(460);
  });

  it('holds candor hypotheses during acute distress and suppresses everything on crisis', async () => {
    const brief = await runSubconsciousStrategist({
      userId: 'u-distress',
      recentSummaries: [],
      commitments: [
        {
          summary: 'Talk to manager about promotion',
          status: 'deferred',
          deferCount: 3,
          topic: 'manager',
        },
      ],
      sleepHoursLast3Nights: [4.8, 5.1, 5.3],
    });

    expect(renderStrategistBrief(brief, { crisisRisk: true })).toBe('');
    const distressed = renderStrategistBrief(brief, { acuteDistress: true });
    expect(distressed).toContain('energy_pattern');
    expect(distressed).not.toContain('avoidance_loop');
  });

  it('falls back cleanly when the deep reasoning model throws', async () => {
    const brief = await runSubconsciousStrategist(
      {
        userId: 'u-fallback',
        recentSummaries: [],
        commitments: [
          {
            summary: 'Start strength training',
            status: 'deferred',
            deferCount: 2,
            topic: 'health',
          },
        ],
      },
      {
        deepModel: async () => {
          throw new Error('vertex timeout');
        },
      }
    );
    expect(brief.source).toBe('deterministic');
    expect(brief.hypotheses[0]?.kind).toBe('avoidance_loop');
  });
});

describe('OutcomeAdaptiveCoach', () => {
  it('learns per-user move effectiveness and selects loving candor for trusted callers when effective', () => {
    let profile: AdaptiveCoachProfile = { userId: 'u-1', moveStats: {} };

    profile = recordCoachingMoveOutcome(profile, 'loving_candor', 'followed_through');
    profile = recordCoachingMoveOutcome(profile, 'loving_candor', 'shifted_perspective');
    profile = recordCoachingMoveOutcome(profile, 'tiny_step', 'resisted');

    expect(profile.moveStats.loving_candor?.successes).toBe(2);
    const stance = selectCoachingStance(profile, {
      rationalizingLoop: true,
      relationshipDepth: 'trusted',
    });
    expect(stance.primaryMove).toBe('loving_candor');
    expect(stance.candorLevel).toBe('direct');
  });

  it('enforces reflection balance (R:Q >= 2) and never pushes candor on brand-new callers or acute distress', () => {
    const profile: AdaptiveCoachProfile = {
      userId: 'u-2',
      moveStats: { loving_candor: { successes: 10, failures: 0 } },
      callReflections: 1,
      callQuestions: 2,
    };

    const newCaller = selectCoachingStance(profile, {
      rationalizingLoop: true,
      relationshipDepth: 'new',
    });
    expect(newCaller.primaryMove).not.toBe('loving_candor');
    expect(newCaller.preferReflectionOverQuestion).toBe(true);
    expect(newCaller.promptGuidance).toContain('End with a reflection instead of a question');

    const distressed = selectCoachingStance(profile, {
      acuteDistress: true,
      relationshipDepth: 'trusted',
    });
    expect(distressed.primaryMove).toBe('gentle_reflection');
    expect(distressed.candorLevel).toBe('gentle');
  });
});

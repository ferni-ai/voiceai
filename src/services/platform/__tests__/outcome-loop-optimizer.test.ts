import { describe, expect, it } from 'vitest';

import {
  optimizeOutcomeCheckinPlan,
  type CheckinArmSpec,
  type CheckinOutcomeRecord,
  type OutcomeOptimizerPolicy,
} from '../outcome-loop-optimizer.js';

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

const ARMS: readonly CheckinArmSpec[] = [
  { armId: 'voice-morning', channel: 'voice', timeWindow: 'morning', framingStyle: 'encouraging' },
  { armId: 'sms-evening', channel: 'sms', timeWindow: 'evening', framingStyle: 'action_microstep' },
];

const POLICY: OutcomeOptimizerPolicy = {
  nowMs: NOW,
  halfLifeDays: 14,
  explorationWeight: 0.2,
  maxFatigueRate: 0.25,
  maxConsecutiveSkips: 3,
  baseCadenceHours: 24,
  maxCadenceHours: 168,
};

describe('outcome-loop-optimizer', () => {
  it('selects the arm with higher recency-weighted completion posterior', () => {
    const outcomes: CheckinOutcomeRecord[] = [
      { armId: 'voice-morning', outcome: 'skipped', observedAtMs: NOW - 2 * DAY },
      { armId: 'sms-evening', outcome: 'completed', observedAtMs: NOW - DAY },
      { armId: 'sms-evening', outcome: 'completed', observedAtMs: NOW - 1000 },
    ];
    const plan = optimizeOutcomeCheckinPlan(ARMS, outcomes, POLICY);
    expect(plan.shouldPauseProactive).toBe(false);
    expect(plan.recommendedArmId).toBe('sms-evening');
    expect(plan.recommendedCadenceHours).toBe(24);
  });

  it('pauses proactive check-ins and backs off cadence after consecutive skips', () => {
    const outcomes: CheckinOutcomeRecord[] = [
      { armId: 'sms-evening', outcome: 'skipped', observedAtMs: NOW - 3 * DAY },
      { armId: 'sms-evening', outcome: 'skipped', observedAtMs: NOW - 2 * DAY },
      { armId: 'sms-evening', outcome: 'skipped', observedAtMs: NOW - DAY },
    ];
    const plan = optimizeOutcomeCheckinPlan(ARMS, outcomes, POLICY);
    expect(plan.shouldPauseProactive).toBe(true);
    expect(plan.recommendedArmId).toBeNull();
    expect(plan.consecutiveSkips).toBe(3);
    expect(plan.recommendedCadenceHours).toBe(168);
  });

  it('suppresses arms exceeding fatigue guardrail even with high prior completions', () => {
    const outcomes: CheckinOutcomeRecord[] = [
      { armId: 'voice-morning', outcome: 'completed', observedAtMs: NOW - 20 * DAY },
      { armId: 'voice-morning', outcome: 'negative_fatigue', observedAtMs: NOW - DAY },
      { armId: 'sms-evening', outcome: 'completed', observedAtMs: NOW - 2 * DAY },
      { armId: 'sms-evening', outcome: 'completed', observedAtMs: NOW - 3 * DAY },
      { armId: 'sms-evening', outcome: 'completed', observedAtMs: NOW - 4 * DAY },
      { armId: 'sms-evening', outcome: 'completed', observedAtMs: NOW - 5 * DAY },
    ];
    const plan = optimizeOutcomeCheckinPlan(ARMS, outcomes, POLICY);
    const voiceScore = plan.armScores.find((a) => a.armId === 'voice-morning');
    expect(voiceScore?.suppressedByFatigue).toBe(true);
    expect(plan.recommendedArmId).toBe('sms-evening');
  });

  it('returns paused plan safely when no candidate arms are configured', () => {
    const plan = optimizeOutcomeCheckinPlan([], [], POLICY);
    expect(plan.shouldPauseProactive).toBe(true);
    expect(plan.recommendedArmId).toBeNull();
    expect(plan.reasoning).toBe('no_candidate_arms_configured');
  });
});

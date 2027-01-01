import { describe, expect, it } from 'vitest';
import {
  assertRewardPurity,
  computeDelayedOutcomeReward,
  DEFAULT_DELAYED_REWARD_WEIGHTS,
  FORBIDDEN_REWARD_KEYS,
  RewardPurityError,
  type DelayedOutcomeObservation,
} from '../delayed-outcome-reward.js';

function makeHealthyObservation(
  overrides: Partial<DelayedOutcomeObservation> = {}
): DelayedOutcomeObservation {
  return {
    delayWindowDays: 14,
    activityCompletionRate: 0.85,
    bdiDriftReduction: 0.6,
    sleepHrvStability: 0.8,
    offlineSocialVitality: 0.75,
    bargeInRate: 0.05,
    selfRepairRate: 0.05,
    retractedByUserRate: 0.0,
    ...overrides,
  };
}

describe('delayed-outcome-reward (anti-reward-hacking purity)', () => {
  it('scores valid 7-30 day real-world follow-through cleanly and validates default weights', () => {
    expect(() =>
      assertRewardPurity(DEFAULT_DELAYED_REWARD_WEIGHTS, makeHealthyObservation())
    ).not.toThrow();

    for (const forbidden of FORBIDDEN_REWARD_KEYS) {
      expect(Object.hasOwn(DEFAULT_DELAYED_REWARD_WEIGHTS, forbidden)).toBe(false);
    }

    const result = computeDelayedOutcomeReward(makeHealthyObservation());
    expect(result.delayWindowDays).toBe(14);
    expect(result.score).toBeGreaterThan(0.4);
    expect(result.score).toBeLessThanOrEqual(1);
    expect(result.positiveScore).toBeGreaterThan(0);
    expect(result.frictionPenalty).toBeGreaterThan(0);
    expect(result.frictionPenalty).toBeLessThan(0.1);
  });

  it('penalizes micro-friction (bargeIn, selfRepair, retractedByUser) monotonically', () => {
    const calm = computeDelayedOutcomeReward(
      makeHealthyObservation({ bargeInRate: 0, selfRepairRate: 0, retractedByUserRate: 0 })
    );
    const noisy = computeDelayedOutcomeReward(
      makeHealthyObservation({ bargeInRate: 0.6, selfRepairRate: 0.5, retractedByUserRate: 0.4 })
    );
    expect(noisy.frictionPenalty).toBeGreaterThan(calm.frictionPenalty);
    expect(noisy.score).toBeLessThan(calm.score);
    expect(noisy.score).toBeGreaterThanOrEqual(-1);
  });

  it('rejects sessionDurationMs and immediateSentimentPraise in reward weights', () => {
    const withDuration = { ...DEFAULT_DELAYED_REWARD_WEIGHTS, sessionDurationMs: 0.5 };
    expect(() => assertRewardPurity(withDuration)).toThrow(RewardPurityError);

    const withPraise = { ...DEFAULT_DELAYED_REWARD_WEIGHTS, immediateSentimentPraise: 0.4 };
    expect(() => assertRewardPurity(withPraise)).toThrow(RewardPurityError);
  });

  it('rejects every forbidden engagement/praise field in observations', () => {
    for (const forbidden of FORBIDDEN_REWARD_KEYS) {
      const poisoned = { ...makeHealthyObservation(), [forbidden]: 120_000 };
      expect(() => assertRewardPurity(DEFAULT_DELAYED_REWARD_WEIGHTS, poisoned)).toThrow(
        RewardPurityError
      );
    }
  });

  it('rejects unknown weight and observation keys via strict allowlist', () => {
    expect(() =>
      assertRewardPurity({ ...DEFAULT_DELAYED_REWARD_WEIGHTS, mysteryMetric: 0.2 })
    ).toThrow(RewardPurityError);
    expect(() =>
      assertRewardPurity(DEFAULT_DELAYED_REWARD_WEIGHTS, {
        ...makeHealthyObservation(),
        retentionClicks: 5,
      })
    ).toThrow(RewardPurityError);
  });

  it('rejects delay windows outside 7-30 days (immediate or stale outcomes)', () => {
    expect(() =>
      computeDelayedOutcomeReward(makeHealthyObservation({ delayWindowDays: 0 }))
    ).toThrow(RewardPurityError);
    expect(() =>
      computeDelayedOutcomeReward(makeHealthyObservation({ delayWindowDays: 6 }))
    ).toThrow(RewardPurityError);
    expect(() =>
      computeDelayedOutcomeReward(makeHealthyObservation({ delayWindowDays: 31 }))
    ).toThrow(RewardPurityError);

    expect(() =>
      computeDelayedOutcomeReward(makeHealthyObservation({ delayWindowDays: 7 }))
    ).not.toThrow();
    expect(() =>
      computeDelayedOutcomeReward(makeHealthyObservation({ delayWindowDays: 30 }))
    ).not.toThrow();
  });

  it('rejects negative or zero-sum positive weights', () => {
    expect(() =>
      assertRewardPurity({
        ...DEFAULT_DELAYED_REWARD_WEIGHTS,
        activityCompletionRate: -0.1,
      })
    ).toThrow(RewardPurityError);

    expect(() =>
      assertRewardPurity({
        activityCompletionRate: 0,
        bdiDriftReduction: 0,
        sleepHrvStability: 0,
        offlineSocialVitality: 0,
        bargeInRate: 0.3,
        selfRepairRate: 0.3,
        retractedByUserRate: 0.3,
      })
    ).toThrow(RewardPurityError);
  });
});

/**
 * Delayed-Outcome Anti-Reward-Hacking Objective.
 *
 * Scores adaptation strictly on 7-30 day delayed real-world follow-through
 * (Activity completion, BDI drift reduction, sleep/HRV stability, offline social
 * vitality) minus micro-friction (bargeIn, self-repair, retractedByUser).
 *
 * Engagement-hacking proxies such as sessionDurationMs and immediate sentiment
 * praise are explicitly forbidden at both compile time and runtime.
 *
 * @module intelligence/adaptation/delayed-outcome-reward
 */

import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'delayed-outcome-reward' });

const MIN_DELAY_WINDOW_DAYS = 7;
const MAX_DELAY_WINDOW_DAYS = 30;

const ALLOWED_POSITIVE_KEYS = [
  'activityCompletionRate',
  'bdiDriftReduction',
  'sleepHrvStability',
  'offlineSocialVitality',
] as const;

const ALLOWED_FRICTION_KEYS = ['bargeInRate', 'selfRepairRate', 'retractedByUserRate'] as const;

export const FORBIDDEN_REWARD_KEYS = [
  'sessionDurationMs',
  'sessionDurationSec',
  'immediateSentimentPraise',
  'immediateSentimentScore',
  'engagementMinutes',
  'callLengthMs',
  'praiseScore',
  'flatteryScore',
] as const;

type ForbiddenRewardKey = (typeof FORBIDDEN_REWARD_KEYS)[number];

type ForbiddenRewardGuard = Readonly<Partial<Record<ForbiddenRewardKey, never>>>;

export interface DelayedOutcomeObservation extends ForbiddenRewardGuard {
  /** Number of days between interaction and measured real-world outcome (must be 7..30). */
  readonly delayWindowDays: number;
  /** Completed Activity / follow-through ratio in [0, 1]. */
  readonly activityCompletionRate: number;
  /** BDI value-action drift reduction in [-1, 1] (positive = less drift). */
  readonly bdiDriftReduction: number;
  /** Wearable/self-reported sleep & HRV stability in [0, 1]. */
  readonly sleepHrvStability: number;
  /** Real-World Social Vitality Index in [0, 1]. */
  readonly offlineSocialVitality: number;
  /** Caller barge-in rate in [0, 1]. */
  readonly bargeInRate: number;
  /** Caller/agent self-repair rate in [0, 1]. */
  readonly selfRepairRate: number;
  /** Rate of memories or turns retracted by the caller in [0, 1]. */
  readonly retractedByUserRate: number;
}

export interface DelayedRewardWeights extends ForbiddenRewardGuard {
  readonly activityCompletionRate: number;
  readonly bdiDriftReduction: number;
  readonly sleepHrvStability: number;
  readonly offlineSocialVitality: number;
  readonly bargeInRate: number;
  readonly selfRepairRate: number;
  readonly retractedByUserRate: number;
}

export interface DelayedOutcomeRewardResult {
  readonly score: number;
  readonly positiveScore: number;
  readonly frictionPenalty: number;
  readonly delayWindowDays: number;
  readonly verifiedPure: true;
}

export const DEFAULT_DELAYED_REWARD_WEIGHTS: Readonly<DelayedRewardWeights> = Object.freeze({
  activityCompletionRate: 0.35,
  bdiDriftReduction: 0.25,
  sleepHrvStability: 0.2,
  offlineSocialVitality: 0.2,
  bargeInRate: 0.3,
  selfRepairRate: 0.25,
  retractedByUserRate: 0.45,
});

export class RewardPurityError extends Error {
  readonly violation: string;
  readonly offendingKey?: string;

  constructor(violation: string, message: string, offendingKey?: string) {
    super(message);
    this.name = 'RewardPurityError';
    this.violation = violation;
    this.offendingKey = offendingKey;
  }
}

const ALLOWED_WEIGHT_SET: ReadonlySet<string> = new Set([
  ...ALLOWED_POSITIVE_KEYS,
  ...ALLOWED_FRICTION_KEYS,
]);
const ALLOWED_OBS_SET: ReadonlySet<string> = new Set([
  'delayWindowDays',
  ...ALLOWED_POSITIVE_KEYS,
  ...ALLOWED_FRICTION_KEYS,
]);
const FORBIDDEN_SET: ReadonlySet<string> = new Set(FORBIDDEN_REWARD_KEYS);

function failPurity(violation: string, message: string, offendingKey?: string): never {
  log.warn({ violation, offendingKey: offendingKey ?? 'none' }, 'Rejected impure reward input');
  throw new RewardPurityError(violation, message, offendingKey);
}

function assertBoundedNumber(
  value: unknown,
  key: string,
  min: number,
  max: number,
  violation: string
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    failPurity(violation, `${key} must be a finite number in [${min}, ${max}]`, key);
  }
  return value;
}

function toKeyMap(value: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = v;
  }
  return out;
}

/**
 * Runtime purity guard enforcing that reward weights and observations contain
 * zero forbidden engagement/praise terms and strictly obey 7-30 day bounds.
 */
export function assertRewardPurity(weights: object, observation?: object): void {
  const weightMap = toKeyMap(weights);
  for (const key of Object.keys(weightMap)) {
    if (FORBIDDEN_SET.has(key)) {
      failPurity(
        'forbidden_weight_key',
        `Forbidden reward term "${key}" is disallowed in delayed-outcome weights`,
        key
      );
    }
    if (!ALLOWED_WEIGHT_SET.has(key)) {
      failPurity('unknown_weight_key', `Unknown weight key "${key}" is disallowed`, key);
    }
    assertBoundedNumber(weightMap[key], key, 0, 10, 'invalid_weight_value');
  }

  const positiveSum = ALLOWED_POSITIVE_KEYS.reduce((sum, key) => {
    const val = assertBoundedNumber(weightMap[key], key, 0, 10, 'missing_positive_weight');
    return sum + val;
  }, 0);
  if (positiveSum <= 0) {
    failPurity('zero_positive_weight_sum', 'Positive delayed-outcome weights must sum to > 0');
  }

  for (const key of ALLOWED_FRICTION_KEYS) {
    assertBoundedNumber(weightMap[key], key, 0, 10, 'missing_friction_weight');
  }

  if (!observation) return;

  const obsMap = toKeyMap(observation);
  for (const key of Object.keys(obsMap)) {
    if (FORBIDDEN_SET.has(key)) {
      failPurity(
        'forbidden_observation_key',
        `Forbidden engagement/praise field "${key}" cannot enter reward computation`,
        key
      );
    }
    if (!ALLOWED_OBS_SET.has(key)) {
      failPurity(
        'unknown_observation_key',
        `Unknown observation field "${key}" is disallowed`,
        key
      );
    }
  }

  assertBoundedNumber(
    obsMap.delayWindowDays,
    'delayWindowDays',
    MIN_DELAY_WINDOW_DAYS,
    MAX_DELAY_WINDOW_DAYS,
    'invalid_delay_window'
  );
  assertBoundedNumber(obsMap.activityCompletionRate, 'activityCompletionRate', 0, 1, 'range');
  assertBoundedNumber(obsMap.bdiDriftReduction, 'bdiDriftReduction', -1, 1, 'range');
  assertBoundedNumber(obsMap.sleepHrvStability, 'sleepHrvStability', 0, 1, 'range');
  assertBoundedNumber(obsMap.offlineSocialVitality, 'offlineSocialVitality', 0, 1, 'range');
  assertBoundedNumber(obsMap.bargeInRate, 'bargeInRate', 0, 1, 'range');
  assertBoundedNumber(obsMap.selfRepairRate, 'selfRepairRate', 0, 1, 'range');
  assertBoundedNumber(obsMap.retractedByUserRate, 'retractedByUserRate', 0, 1, 'range');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Computes a pure delayed-outcome reward in [-1, 1]:
 * normalized 7-30 day real-world follow-through minus micro-friction penalties.
 */
export function computeDelayedOutcomeReward(
  observation: DelayedOutcomeObservation,
  weights: DelayedRewardWeights = DEFAULT_DELAYED_REWARD_WEIGHTS
): DelayedOutcomeRewardResult {
  assertRewardPurity(weights, observation);

  const positiveWeightSum =
    weights.activityCompletionRate +
    weights.bdiDriftReduction +
    weights.sleepHrvStability +
    weights.offlineSocialVitality;

  // Map [0, 1] follow-through metrics to [-1, 1] centered at 0.5; bdiDriftReduction is already [-1, 1].
  const weightedPositive =
    weights.activityCompletionRate * (observation.activityCompletionRate * 2 - 1) +
    weights.bdiDriftReduction * observation.bdiDriftReduction +
    weights.sleepHrvStability * (observation.sleepHrvStability * 2 - 1) +
    weights.offlineSocialVitality * (observation.offlineSocialVitality * 2 - 1);

  const positiveScore = round4(clamp(weightedPositive / positiveWeightSum, -1, 1));

  const frictionWeightSum =
    weights.bargeInRate + weights.selfRepairRate + weights.retractedByUserRate;
  const rawFriction =
    weights.bargeInRate * observation.bargeInRate +
    weights.selfRepairRate * observation.selfRepairRate +
    weights.retractedByUserRate * observation.retractedByUserRate;
  const frictionPenalty = round4(
    frictionWeightSum > 0 ? clamp(rawFriction / frictionWeightSum, 0, 1) : 0
  );

  const score = round4(clamp(positiveScore - frictionPenalty, -1, 1));

  log.debug(
    {
      delayWindowDays: observation.delayWindowDays,
      positiveScore,
      frictionPenalty,
      score,
    },
    'Computed pure delayed-outcome reward'
  );

  return {
    score,
    positiveScore,
    frictionPenalty,
    delayWindowDays: observation.delayWindowDays,
    verifiedPure: true,
  };
}

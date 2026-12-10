/**
 * PEARL / cMABxBCT Contextual Coaching Bandit.
 *
 * Selects among 8 evidence-based Behavior Change Techniques (BCTs) conditioned on
 * acoustic load, biometric recovery, Rubicon phase, and 14-day velocity. Updates
 * strictly from PR 11.1's 7-30 day delayed-outcome reward objective (zero
 * engagement-hacking proxies). Gated by `CMAB_BCT_COACHING` (off by default).
 *
 * @module intelligence/coaching/bct-bandit
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'bct-bandit' });

export const BCT_ARMS = [
  'mi_change_talk',
  'mi_complex_reflection',
  'woop_implementation_intention',
  'aact_counterfactual_premortem',
  'micro_habit_tiny_step',
  'wrosch_disengagement',
  'hold_ambiguity',
  'social_bridge_to_human',
] as const;

export type BctArm = (typeof BCT_ARMS)[number];

export const RUBICON_PHASES = [
  'pre_decisional',
  'pre_actional',
  'actional',
  'post_actional',
] as const;

export type RubiconPhase = (typeof RUBICON_PHASES)[number];

export interface BctContext {
  readonly acousticLoad: number;
  readonly biometricRecovery: number;
  readonly rubiconPhase: RubiconPhase;
  readonly velocity14d: number;
}

/** Structurally compatible with PR 11.1's `DelayedOutcomeRewardResult`. */
export interface BanditDelayedReward {
  readonly score: number;
  readonly positiveScore: number;
  readonly frictionPenalty: number;
  readonly delayWindowDays: number;
  readonly verifiedPure: true;
}

export interface BctArmPosterior {
  readonly pulls: number;
  readonly rewardSum: number;
  readonly aInv: readonly number[];
  readonly b: readonly number[];
}

export interface BctBanditState {
  readonly version: 1;
  readonly alpha: number;
  readonly totalUpdates: number;
  readonly arms: Readonly<Record<BctArm, BctArmPosterior>>;
}

export interface BctSelectionResult {
  readonly active: boolean;
  readonly arm: BctArm | null;
  readonly reason: 'selected' | 'flag_off';
  readonly ucbScore: number | null;
  readonly suppressedArms: readonly BctArm[];
}

export const BANDIT_HIGH_LOAD_MASK_THRESHOLD = 0.72;
const FEATURE_DIM = 8;
const DEFAULT_ALPHA = 0.65;
const HIGH_EFFORT_ARMS: ReadonlySet<BctArm> = new Set([
  'aact_counterfactual_premortem',
  'woop_implementation_intention',
]);
const FORBIDDEN_ENGAGEMENT_KEYS: ReadonlySet<string> = new Set([
  'sessionDurationMs',
  'sessionDurationSec',
  'immediateSentimentPraise',
  'immediateSentimentScore',
  'engagementMinutes',
  'callLengthMs',
  'praiseScore',
  'flatteryScore',
]);

export class BanditRewardPurityError extends Error {
  readonly violation: string;
  constructor(violation: string, message: string) {
    super(message);
    this.name = 'BanditRewardPurityError';
    this.violation = violation;
  }
}

export function isCmabBctCoachingOn(env: Env = process.env): boolean {
  return flagOn('CMAB_BCT_COACHING', env);
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

function identityFlat(dim: number): number[] {
  const out = new Array<number>(dim * dim).fill(0);
  for (let i = 0; i < dim; i++) out[i * dim + i] = 1;
  return out;
}

function matVec(mat: readonly number[], vec: readonly number[]): number[] {
  const out = new Array<number>(FEATURE_DIM).fill(0);
  for (let i = 0; i < FEATURE_DIM; i++) {
    let sum = 0;
    const row = i * FEATURE_DIM;
    for (let j = 0; j < FEATURE_DIM; j++) sum += mat[row + j]! * vec[j]!;
    out[i] = sum;
  }
  return out;
}

function dot(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < FEATURE_DIM; i++) sum += a[i]! * b[i]!;
  return sum;
}

/** Maps coaching context into a normalized 8-dim LinUCB feature vector. */
export function encodeBctContext(ctx: BctContext): readonly number[] {
  const load = clamp(Number.isFinite(ctx.acousticLoad) ? ctx.acousticLoad : 0.5, 0, 1);
  const rec = clamp(Number.isFinite(ctx.biometricRecovery) ? ctx.biometricRecovery : 0.5, 0, 1);
  const vel = clamp(Number.isFinite(ctx.velocity14d) ? ctx.velocity14d : 0, -1, 1);
  return [
    1,
    load,
    rec,
    vel,
    ctx.rubiconPhase === 'pre_decisional' ? 1 : 0,
    ctx.rubiconPhase === 'pre_actional' ? 1 : 0,
    ctx.rubiconPhase === 'actional' ? 1 : 0,
    ctx.rubiconPhase === 'post_actional' ? 1 : 0,
  ];
}

/** Creates a fresh ridge-regularized LinUCB bandit state across all 8 BCT arms. */
export function createInitialBctBanditState(alpha = DEFAULT_ALPHA): BctBanditState {
  const arms = {} as Record<BctArm, BctArmPosterior>;
  for (const arm of BCT_ARMS) {
    arms[arm] = {
      pulls: 0,
      rewardSum: 0,
      aInv: identityFlat(FEATURE_DIM),
      b: new Array<number>(FEATURE_DIM).fill(0),
    };
  }
  return { version: 1, alpha: clamp(alpha, 0.05, 3), totalUpdates: 0, arms };
}

/** Runtime purity guard enforcing PR 11.1's verified 7-30 day delayed-outcome objective. */
export function assertBanditRewardPure(reward: object): asserts reward is BanditDelayedReward {
  const map: Record<string, unknown> = Object.fromEntries(Object.entries(reward));
  for (const key of Object.keys(map)) {
    if (FORBIDDEN_ENGAGEMENT_KEYS.has(key)) {
      log.warn({ violation: 'forbidden_engagement_key', key }, 'Rejected impure bandit reward');
      throw new BanditRewardPurityError(
        'forbidden_engagement_key',
        `Forbidden engagement proxy "${key}" cannot train BCT coaching bandit`
      );
    }
  }
  if (map.verifiedPure !== true) {
    log.warn({ violation: 'unverified_reward' }, 'Rejected unverified bandit reward');
    throw new BanditRewardPurityError('unverified_reward', 'Bandit reward requires verifiedPure');
  }
  const days = map.delayWindowDays;
  if (typeof days !== 'number' || !Number.isFinite(days) || days < 7 || days > 30) {
    log.warn({ violation: 'invalid_delay_window' }, 'Rejected out-of-window bandit reward');
    throw new BanditRewardPurityError('invalid_delay_window', 'delayWindowDays must be in [7, 30]');
  }
  const score = map.score;
  if (typeof score !== 'number' || !Number.isFinite(score) || score < -1 || score > 1) {
    log.warn({ violation: 'invalid_reward_score' }, 'Rejected invalid bandit reward score');
    throw new BanditRewardPurityError('invalid_reward_score', 'score must be in [-1, 1]');
  }
}

/** Static baseline heuristic (PEARL non-personalized reference rule) for N-of-1 MRT evaluation. */
export function selectStaticRuleBct(ctx: BctContext): BctArm {
  if (ctx.acousticLoad >= BANDIT_HIGH_LOAD_MASK_THRESHOLD) return 'mi_complex_reflection';
  switch (ctx.rubiconPhase) {
    case 'pre_decisional':
      return 'mi_change_talk';
    case 'pre_actional':
      return 'woop_implementation_intention';
    case 'actional':
      return 'micro_habit_tiny_step';
    case 'post_actional':
      return ctx.velocity14d < -0.2 ? 'wrosch_disengagement' : 'social_bridge_to_human';
  }
}

/** Selects the optimal BCT arm via contextual LinUCB (no-op when flag is off). */
export function selectBctArm(
  state: BctBanditState,
  ctx: BctContext,
  env: Env = process.env
): BctSelectionResult {
  if (!isCmabBctCoachingOn(env)) {
    return { active: false, arm: null, reason: 'flag_off', ucbScore: null, suppressedArms: [] };
  }
  const x = encodeBctContext(ctx);
  const highLoad = ctx.acousticLoad >= BANDIT_HIGH_LOAD_MASK_THRESHOLD;
  const suppressedArms: BctArm[] = highLoad ? [...HIGH_EFFORT_ARMS] : [];
  let bestArm: BctArm = 'mi_complex_reflection';
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const arm of BCT_ARMS) {
    if (highLoad && HIGH_EFFORT_ARMS.has(arm)) continue;
    const p = state.arms[arm];
    const mean = dot(matVec(p.aInv, p.b), x);
    const variance = Math.max(0, dot(x, matVec(p.aInv, x)));
    const ucb = mean + state.alpha * Math.sqrt(variance);
    if (ucb > bestScore) {
      bestScore = ucb;
      bestArm = arm;
    }
  }

  const ucbScore = Math.round(bestScore * 10_000) / 10_000;
  log.debug(
    { arm: bestArm, rubiconPhase: ctx.rubiconPhase, highLoad, ucbScore },
    'Selected BCT coaching arm'
  );
  return { active: true, arm: bestArm, reason: 'selected', ucbScore, suppressedArms };
}

/** Updates the selected BCT arm posterior via Sherman-Morrison LinUCB on delayed outcomes. */
export function updateBctBandit(
  state: BctBanditState,
  arm: BctArm,
  ctx: BctContext,
  reward: BanditDelayedReward,
  env: Env = process.env
): BctBanditState {
  assertBanditRewardPure(reward);
  if (!isCmabBctCoachingOn(env)) return state;

  const x = encodeBctContext(ctx);
  const prev = state.arms[arm];
  const ax = matVec(prev.aInv, x);
  const denom = 1 + dot(x, ax);
  const nextAInv = new Array<number>(FEATURE_DIM * FEATURE_DIM);
  for (let i = 0; i < FEATURE_DIM; i++) {
    const row = i * FEATURE_DIM;
    for (let j = 0; j < FEATURE_DIM; j++) {
      nextAInv[row + j] = prev.aInv[row + j]! - (ax[i]! * ax[j]!) / denom;
    }
  }

  const nextArm: BctArmPosterior = {
    pulls: prev.pulls + 1,
    rewardSum: Math.round((prev.rewardSum + reward.score) * 10_000) / 10_000,
    aInv: nextAInv,
    b: prev.b.map((val, i) => val + reward.score * x[i]!),
  };
  log.info(
    {
      arm,
      pulls: nextArm.pulls,
      delayWindowDays: reward.delayWindowDays,
      rewardScore: reward.score,
    },
    'Updated BCT bandit posterior from delayed outcome'
  );
  return {
    ...state,
    totalUpdates: state.totalUpdates + 1,
    arms: { ...state.arms, [arm]: nextArm },
  };
}

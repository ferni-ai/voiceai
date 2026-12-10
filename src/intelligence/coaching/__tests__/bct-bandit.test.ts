import { describe, expect, it } from 'vitest';

import {
  computeDelayedOutcomeReward,
  type DelayedOutcomeObservation,
} from '../../adaptation/index.js';
import {
  assertBanditRewardPure,
  BanditRewardPurityError,
  BCT_ARMS,
  createInitialBctBanditState,
  selectBctArm,
  selectStaticRuleBct,
  updateBctBandit,
  type BctArm,
  type BctContext,
} from '../index.js';

const ENV_ON = { CMAB_BCT_COACHING: 'on' };

function makeDelayedReward(followThrough: number, bdiDelta: number, friction = 0.05) {
  const obs: DelayedOutcomeObservation = {
    delayWindowDays: 14,
    activityCompletionRate: followThrough,
    bdiDriftReduction: bdiDelta,
    sleepHrvStability: 0.72,
    offlineSocialVitality: 0.7,
    bargeInRate: friction,
    selfRepairRate: friction,
    retractedByUserRate: 0,
  };
  return computeDelayedOutcomeReward(obs);
}

describe('PEARL / cMABxBCT contextual coaching bandit', () => {
  it('preserves byte-identical flag-off parity when CMAB_BCT_COACHING is unset or off', () => {
    const initial = createInitialBctBanditState();
    const ctx: BctContext = {
      acousticLoad: 0.25,
      biometricRecovery: 0.8,
      rubiconPhase: 'pre_actional',
      velocity14d: 0.2,
    };

    expect(selectBctArm(initial, ctx, {})).toEqual({
      active: false,
      arm: null,
      reason: 'flag_off',
      ucbScore: null,
      suppressedArms: [],
    });
    expect(selectBctArm(initial, ctx, { CMAB_BCT_COACHING: 'off' }).active).toBe(false);

    const pureReward = makeDelayedReward(0.85, 0.45);
    const updated = updateBctBandit(initial, 'mi_complex_reflection', ctx, pureReward, {});
    expect(updated).toBe(initial);
  });

  it('covers all 8 evidence-based BCT arms and masks high-effort arms under high acoustic load', () => {
    expect(BCT_ARMS).toEqual([
      'mi_change_talk',
      'mi_complex_reflection',
      'woop_implementation_intention',
      'aact_counterfactual_premortem',
      'micro_habit_tiny_step',
      'wrosch_disengagement',
      'hold_ambiguity',
      'social_bridge_to_human',
    ]);

    const state = createInitialBctBanditState();
    const highLoadCtx: BctContext = {
      acousticLoad: 0.85,
      biometricRecovery: 0.35,
      rubiconPhase: 'pre_actional',
      velocity14d: -0.3,
    };
    const selection = selectBctArm(state, highLoadCtx, ENV_ON);
    expect(selection.active).toBe(true);
    expect(selection.suppressedArms).toContain('aact_counterfactual_premortem');
    expect(selection.suppressedArms).toContain('woop_implementation_intention');
    expect(selection.arm).not.toBe('aact_counterfactual_premortem');
    expect(selection.arm).not.toBe('woop_implementation_intention');
  });

  it('strictly rejects engagement-hacking proxies and unverified or out-of-window rewards', () => {
    const pureReward = makeDelayedReward(0.8, 0.3);
    expect(() => assertBanditRewardPure(pureReward)).not.toThrow();

    expect(() => assertBanditRewardPure({ ...pureReward, sessionDurationMs: 900_000 })).toThrow(
      BanditRewardPurityError
    );

    expect(() => assertBanditRewardPure({ ...pureReward, immediateSentimentPraise: 0.95 })).toThrow(
      BanditRewardPurityError
    );

    expect(() => assertBanditRewardPure({ ...pureReward, verifiedPure: false })).toThrow(
      BanditRewardPurityError
    );

    expect(() => assertBanditRewardPure({ ...pureReward, delayWindowDays: 2 })).toThrow(
      BanditRewardPurityError
    );
  });

  it('outperforms static heuristic rules on simulated N-of-1 MRT delayed outcomes', () => {
    // Fictional caller Sam Rivera responds best to personalized BCTs that differ
    // from the non-personalized static baseline in each context regime.
    const contexts: readonly BctContext[] = [
      {
        acousticLoad: 0.2,
        biometricRecovery: 0.85,
        rubiconPhase: 'pre_actional',
        velocity14d: 0.3,
      },
      { acousticLoad: 0.3, biometricRecovery: 0.78, rubiconPhase: 'actional', velocity14d: -0.25 },
      {
        acousticLoad: 0.22,
        biometricRecovery: 0.8,
        rubiconPhase: 'pre_decisional',
        velocity14d: 0.1,
      },
      { acousticLoad: 0.82, biometricRecovery: 0.3, rubiconPhase: 'actional', velocity14d: -0.4 },
    ];

    const samOracle = (
      ctx: BctContext,
      arm: BctArm
    ): { follow: number; bdi: number; fric: number } => {
      if (ctx.acousticLoad >= 0.72) {
        return arm === 'hold_ambiguity'
          ? { follow: 0.88, bdi: 0.6, fric: 0.02 }
          : { follow: 0.35, bdi: -0.1, fric: 0.35 };
      }
      if (ctx.rubiconPhase === 'pre_actional') {
        return arm === 'aact_counterfactual_premortem'
          ? { follow: 0.92, bdi: 0.65, fric: 0.02 }
          : { follow: 0.38, bdi: -0.05, fric: 0.28 };
      }
      if (ctx.rubiconPhase === 'actional') {
        return arm === 'social_bridge_to_human'
          ? { follow: 0.9, bdi: 0.55, fric: 0.03 }
          : { follow: 0.4, bdi: -0.05, fric: 0.25 };
      }
      return arm === 'mi_complex_reflection'
        ? { follow: 0.89, bdi: 0.58, fric: 0.02 }
        : { follow: 0.42, bdi: -0.05, fric: 0.22 };
    };

    let state = createInitialBctBanditState(0.5);
    const totalTrials = 64;
    const evalStart = 32;
    let banditEvalSum = 0;
    let staticEvalSum = 0;

    for (let t = 0; t < totalTrials; t++) {
      const ctx = contexts[t % contexts.length]!;
      const chosen = selectBctArm(state, ctx, ENV_ON).arm!;
      const chosenOut = samOracle(ctx, chosen);
      const chosenReward = makeDelayedReward(chosenOut.follow, chosenOut.bdi, chosenOut.fric);
      state = updateBctBandit(state, chosen, ctx, chosenReward, ENV_ON);

      const staticArm = selectStaticRuleBct(ctx);
      const staticOut = samOracle(ctx, staticArm);
      const staticReward = makeDelayedReward(staticOut.follow, staticOut.bdi, staticOut.fric);

      if (t >= evalStart) {
        banditEvalSum += chosenReward.score;
        staticEvalSum += staticReward.score;
      }
    }

    const evalCount = totalTrials - evalStart;
    const banditMean = banditEvalSum / evalCount;
    const staticMean = staticEvalSum / evalCount;

    expect(state.totalUpdates).toBe(totalTrials);
    expect(banditMean).toBeGreaterThan(staticMean + 0.15);
  });
});

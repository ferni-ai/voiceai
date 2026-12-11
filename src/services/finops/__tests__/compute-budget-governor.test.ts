import { describe, expect, it, vi } from 'vitest';

import type { FallbackLogger } from '../../../utils/safe-logger.js';
import {
  calculateMonthlyComputeBudget,
  FAMILY_SEAT_ADDON_PRICE_USD,
  getTierEntitlement,
  GROSS_MARGIN_FLOOR,
  HORIZON_STOREKIT_SKUS,
  MAX_FAMILY_SEAT_ADDONS,
  resolveHorizonTier,
  TIER_ENTITLEMENTS,
} from '../../billing/tier-entitlements.js';
import { PRICING } from '../../observability/finops-prices.js';
import {
  createComputeBudgetGovernor,
  createInMemoryComputeBudgetStore,
  meterUsageCost,
  type ComputeUsageEvent,
  type ThrottleDecision,
} from '../compute-budget-governor.js';

function createSpyLogger(): { readonly logger: FallbackLogger; readonly calls: unknown[][] } {
  const calls: unknown[][] = [];
  const record = (...args: unknown[]): void => {
    calls.push(args);
  };
  const logger: FallbackLogger = {
    info: vi.fn(record),
    warn: vi.fn(record),
    error: vi.fn(record),
    debug: vi.fn(record),
    child: () => logger,
  };
  return { calls, logger };
}

/**
 * Simulate one 60-minute daily power-user session shaped by the current throttle decision.
 * Models 1 hr/day voice + Heartbeat K + System-2 + TEE + Dreaming load while respecting
 * the governor's model downshift, Heartbeat K clamp, Dreaming cadence, TEE toggle, and
 * TTS budget mode (full -> concise -> minimal -> on_device) with zero hard call drops.
 */
function buildAdaptivePowerDayEvent(
  decision: ThrottleDecision,
  dayIndex: number
): ComputeUsageEvent {
  const voiceMinutes = 60;
  const heartbeatMultiplier = 1 + decision.heartbeatK * 0.6;
  const system2Tokens =
    decision.system2Tier === 'full'
      ? 35_000
      : decision.system2Tier === 'standard'
        ? 14_000
        : decision.system2Tier === 'lite'
          ? 4_000
          : 0;
  const dreamingRuns =
    decision.dreamingCadence === 'nightly'
      ? 1
      : decision.dreamingCadence === 'weekly' && dayIndex % 7 === 0
        ? 1
        : 0;
  const ttsCharacters =
    decision.ttsBudgetMode === 'full'
      ? 5_500
      : decision.ttsBudgetMode === 'concise'
        ? 2_200
        : decision.ttsBudgetMode === 'minimal'
          ? 700
          : 0;
  const meteredSttSeconds = decision.band === 'floor' ? 0 : voiceMinutes * 15;
  const llmInputTokens =
    decision.band === 'floor'
      ? 1_200
      : Math.round(voiceMinutes * 350 * heartbeatMultiplier) + system2Tokens;
  const llmOutputTokens =
    decision.band === 'floor'
      ? 250
      : Math.round(voiceMinutes * 120 * heartbeatMultiplier) + Math.round(system2Tokens / 5);

  return {
    sttSeconds: meteredSttSeconds,
    sttProvider: 'cartesia',
    llmModel: decision.recommendedLlmModel,
    llmInputTokens,
    llmOutputTokens,
    ttsCharacters,
    ttsProvider: 'cartesia',
    sessionMinutes: 0,
    teeMinutes: decision.allowTeeOffload ? voiceMinutes * 0.5 : 0,
    teeTokens: decision.allowTeeOffload ? 15_000 : 0,
    dreamingRuns,
    dreamingKind: decision.band === 'normal' ? 'standard' : 'light',
  };
}

describe('tier-entitlements', () => {
  it('replaces uncapped $9.99 family sharing with bounded Core/Pro/Family tiers', () => {
    expect(TIER_ENTITLEMENTS.free.familyShareable).toBe(false);
    expect(TIER_ENTITLEMENTS.core.familyShareable).toBe(false);
    expect(TIER_ENTITLEMENTS.pro.familyShareable).toBe(false);
    expect(TIER_ENTITLEMENTS.pro.monthlyPriceUsd).toBeGreaterThanOrEqual(19.99);
    expect(TIER_ENTITLEMENTS.pro.monthlyPriceUsd).toBeLessThanOrEqual(29.99);
    expect(HORIZON_STOREKIT_SKUS.familySeatMonthly).toBe('com.ferni.addon.family_seat.monthly');
    expect(resolveHorizonTier('friend')).toBe('core');
    expect(resolveHorizonTier('partner')).toBe('pro');
    expect(getTierEntitlement('friend').id).toBe('core');
  });

  it('bounds per-seat family add-on compute budgets and preserves >= 70% gross margin', () => {
    const proSolo = calculateMonthlyComputeBudget({ tier: 'pro', billingCycle: 'monthly' });
    const proFamily3 = calculateMonthlyComputeBudget({
      tier: 'pro',
      billingCycle: 'monthly',
      familyAddonSeats: 3,
    });
    const proOverCap = calculateMonthlyComputeBudget({
      tier: 'pro',
      billingCycle: 'monthly',
      familyAddonSeats: 99,
    });
    const freeAttempt = calculateMonthlyComputeBudget({ tier: 'free', familyAddonSeats: 4 });

    expect(proSolo.grossMarginFloor).toBeGreaterThanOrEqual(GROSS_MARGIN_FLOOR);
    expect(proFamily3.familyAddonSeats).toBe(3);
    expect(proFamily3.totalSeats).toBe(4);
    expect(proFamily3.totalMonthlyRevenueUsd).toBeCloseTo(
      TIER_ENTITLEMENTS.pro.monthlyPriceUsd + 3 * FAMILY_SEAT_ADDON_PRICE_USD,
      2
    );
    expect(proFamily3.totalComputeCeilingUsd).toBeLessThanOrEqual(
      proFamily3.totalMonthlyRevenueUsd * (1 - GROSS_MARGIN_FLOOR) + 0.001
    );
    expect(proFamily3.perSeatComputeCeilingUsd).toBeLessThan(proSolo.perSeatComputeCeilingUsd);
    expect(proOverCap.familyAddonSeats).toBe(MAX_FAMILY_SEAT_ADDONS);
    expect(freeAttempt.familyAddonSeats).toBe(0);
    expect(freeAttempt.totalSeats).toBe(1);
  });
});

describe('compute-budget-governor', () => {
  it('meters STT, LLM, TTS, LiveKit, TEE, and Dreaming using finops-prices.ts rates', () => {
    const breakdown = meterUsageCost({
      sttSeconds: 120,
      sttProvider: 'cartesia',
      llmModel: 'gemini-3.5-flash',
      llmInputTokens: 10_000,
      llmOutputTokens: 2_000,
      ttsCharacters: 1_000,
      ttsProvider: 'cartesia',
      sessionMinutes: 10,
      teeMinutes: 5,
      teeTokens: 4_000,
      dreamingRuns: 1,
      dreamingKind: 'standard',
    });

    expect(breakdown.sttUsd).toBeCloseTo(2 * PRICING.stt.cartesia.perMinute, 6);
    expect(breakdown.llmUsd).toBeCloseTo(
      10 * PRICING.llm['gemini-3.5-flash'].inputPer1KTokens +
        2 * PRICING.llm['gemini-3.5-flash'].outputPer1KTokens,
      6
    );
    expect(breakdown.ttsUsd).toBeCloseTo(1000 * PRICING.tts.cartesia.perCharacter, 6);
    expect(breakdown.livekitUsd).toBeCloseTo(10 * PRICING.livekit.perMinute, 6);
    expect(breakdown.teeUsd).toBeGreaterThan(0);
    expect(breakdown.dreamingUsd).toBeGreaterThan(0);
    expect(breakdown.totalUsd).toBeCloseTo(
      breakdown.sttUsd +
        breakdown.llmUsd +
        breakdown.ttsUsd +
        breakdown.livekitUsd +
        breakdown.teeUsd +
        breakdown.dreamingUsd,
      8
    );
  });

  it('smoothly downshifts K=3->1->0, Dreaming, and System-2 on 1 hr/day power users with >=70% margin and 0 drops', () => {
    const scenarios = [
      { label: 'core-solo', tier: 'core' as const, familyAddonSeats: 0 },
      { label: 'pro-solo', tier: 'pro' as const, familyAddonSeats: 0 },
      { label: 'pro-family-seat', tier: 'pro' as const, familyAddonSeats: 2 },
    ];

    for (const scenario of scenarios) {
      const spy = createSpyLogger();
      const governor = createComputeBudgetGovernor({
        env: { COMPUTE_BUDGET_GOVERNOR: 'on' },
        now: () => Date.UTC(2026, 11, 10, 12, 0, 0),
        logger: spy.logger,
      });

      const observedBands = new Set<string>();
      const observedK = new Set<number>();
      const observedDreaming = new Set<string>();
      const observedSystem2 = new Set<string>();
      let lastDecision = governor.evaluatePolicy({
        accountKey: `acct-${scenario.label}`,
        sessionKey: 'day-0',
        tier: scenario.tier,
        familyAddonSeats: scenario.familyAddonSeats,
      });

      for (let day = 1; day <= 30; day += 1) {
        const event = buildAdaptivePowerDayEvent(lastDecision, day);
        lastDecision = governor.recordUsage(
          {
            accountKey: `acct-${scenario.label}`,
            sessionKey: `day-${day}`,
            tier: scenario.tier,
            familyAddonSeats: scenario.familyAddonSeats,
          },
          event
        );
        observedBands.add(lastDecision.band);
        observedK.add(lastDecision.heartbeatK);
        observedDreaming.add(lastDecision.dreamingCadence);
        observedSystem2.add(lastDecision.system2Tier);
        expect(lastDecision.hardDropCall).toBe(false);
      }

      if (scenario.tier === 'pro') {
        expect(observedK.has(3)).toBe(true);
        expect(observedK.has(1)).toBe(true);
        expect(observedK.has(0)).toBe(true);
        expect(observedDreaming.has('nightly')).toBe(true);
        expect(observedDreaming.has('weekly')).toBe(true);
        expect(observedDreaming.has('paused')).toBe(true);
        expect(observedSystem2.has('full')).toBe(true);
        expect(observedSystem2.has('standard')).toBe(true);
      } else {
        expect(observedK.has(1)).toBe(true);
        expect(observedK.has(0)).toBe(true);
        expect(observedDreaming.has('weekly')).toBe(true);
        expect(observedDreaming.has('paused')).toBe(true);
      }

      expect(observedBands.size).toBeGreaterThanOrEqual(3);
      expect(lastDecision.hardDropCall).toBe(false);
      expect(lastDecision.projectedGrossMargin).toBeGreaterThanOrEqual(GROSS_MARGIN_FLOOR);
    }
  });

  it('slows and pauses Dreaming cadence on inactive users without hard-dropping calls', () => {
    const governor = createComputeBudgetGovernor({
      env: { COMPUTE_BUDGET_GOVERNOR: 'on' },
      now: () => Date.UTC(2026, 11, 10),
    });

    const active = governor.evaluatePolicy({
      accountKey: 'acct-active',
      sessionKey: 'sess-1',
      tier: 'pro',
      daysSinceLastActive: 2,
    });
    const cooling = governor.evaluatePolicy({
      accountKey: 'acct-cooling',
      sessionKey: 'sess-1',
      tier: 'pro',
      daysSinceLastActive: 15,
    });
    const dormant = governor.evaluatePolicy({
      accountKey: 'acct-dormant',
      sessionKey: 'sess-1',
      tier: 'pro',
      daysSinceLastActive: 35,
    });

    expect(active.dreamingCadence).toBe('nightly');
    expect(cooling.dreamingCadence).toBe('weekly');
    expect(dormant.dreamingCadence).toBe('paused');
    expect(dormant.hardDropCall).toBe(false);
  });

  it('maintains strict flag-off parity with uncapped defaults and zero store side effects', () => {
    const store = createInMemoryComputeBudgetStore();
    const saveSpy = vi.spyOn(store, 'saveRecord');
    const spy = createSpyLogger();
    const governor = createComputeBudgetGovernor({
      store,
      env: { COMPUTE_BUDGET_GOVERNOR: 'off' },
      now: () => Date.UTC(2026, 11, 10),
      logger: spy.logger,
    });

    expect(governor.isEnabled()).toBe(false);
    const decision = governor.recordUsage(
      { accountKey: 'acct-flag-off', sessionKey: 'sess-1', tier: 'core' },
      { sttSeconds: 7_200, ttsCharacters: 250_000, sessionMinutes: 120, dreamingRuns: 10 }
    );

    expect(decision.governorActive).toBe(false);
    expect(decision.band).toBe('normal');
    expect(decision.heartbeatK).toBe(3);
    expect(decision.dreamingCadence).toBe('nightly');
    expect(decision.system2Tier).toBe('full');
    expect(decision.hardDropCall).toBe(false);
    expect(decision.monthlySpendUsd).toBe(0);
    expect(saveSpy).not.toHaveBeenCalled();
    expect(spy.calls).toHaveLength(0);
  });

  it('emits structured band-transition logs with zero PII canary leaks', () => {
    const spy = createSpyLogger();
    const governor = createComputeBudgetGovernor({
      env: { COMPUTE_BUDGET_GOVERNOR: 'on' },
      now: () => Date.UTC(2026, 11, 10),
      logger: spy.logger,
    });
    const piiName = 'CANARY_SAM_RIVERA_8841';
    const piiEmail = 'sam.rivera.canary@example.test';

    const decision = governor.recordUsage(
      {
        accountKey: `user:${piiName}:${piiEmail}`,
        sessionKey: `session:${piiEmail}`,
        tier: 'core',
      },
      {
        sttSeconds: 18_000,
        llmModel: 'gemini-3.5-flash',
        llmInputTokens: 2_000_000,
        llmOutputTokens: 400_000,
        ttsCharacters: 120_000,
        sessionMinutes: 300,
        teeMinutes: 200,
        dreamingRuns: 5,
      }
    );

    expect(decision.band).toBe('floor');
    expect(decision.hardDropCall).toBe(false);
    expect(spy.calls.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(spy.calls);
    expect(serialized).not.toContain(piiName);
    expect(serialized).not.toContain(piiEmail);
  });
});

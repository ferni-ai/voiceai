import { describe, expect, it, vi } from 'vitest';

vi.unmock('../../../utils/safe-logger.js');

import { evaluateAllSlos, evaluateSloBurn, isSloBurnAlertsEnabled } from '../burn-rate-engine.js';
import { computeRemainingBudgetPercent } from '../burn-rate-math.js';
import { loadDefaultSloCatalog } from '../slo-catalog.js';

import type {
  AllSlosBurnEvaluation,
  EvaluateSloBurnOptions,
  SloBurnBreach,
  SloBurnEvaluation,
  SloWindowSamples,
  WindowRuleEvaluation,
  WindowSample,
} from '../burn-rate-engine.js';
import type { SloId, SloTarget } from '../slo-catalog.js';

const FIXED_NOW_MS = 1_796_900_000_000;
const ENABLED_OPTS: EvaluateSloBurnOptions = {
  env: { SRE_BURN_RATE_ALERTS: 'on' },
  nowMs: FIXED_NOW_MS,
};
const DISABLED_OPTS: EvaluateSloBurnOptions = {
  env: { SRE_BURN_RATE_ALERTS: 'off' },
  nowMs: FIXED_NOW_MS,
};

function getSlo(id: SloId): SloTarget {
  const slo = loadDefaultSloCatalog().slos.find((entry) => entry.id === id);
  if (!slo) throw new Error(`Missing SLO ${id}`);
  return slo;
}

describe('burn-rate-engine', () => {
  const catalog = loadDefaultSloCatalog();

  it('defaults SRE_BURN_RATE_ALERTS to off and honors flagOn values', () => {
    expect(isSloBurnAlertsEnabled({})).toBe(false);
    expect(isSloBurnAlertsEnabled({ SRE_BURN_RATE_ALERTS: 'off' })).toBe(false);
    expect(isSloBurnAlertsEnabled({ SRE_BURN_RATE_ALERTS: 'false' })).toBe(false);
    expect(isSloBurnAlertsEnabled({ SRE_BURN_RATE_ALERTS: 'on' })).toBe(true);
    expect(isSloBurnAlertsEnabled({ SRE_BURN_RATE_ALERTS: 'true' })).toBe(true);
    expect(isSloBurnAlertsEnabled({ SRE_BURN_RATE_ALERTS: '1' })).toBe(true);
  });

  it('guarantees byte-identical flag-off NOOP parity for single and fleet evaluations', () => {
    const slo = getSlo('voice_turn_g2g_latency');
    const cleanSamples: SloWindowSamples = {
      '5m': { totalEvents: 1000, badEvents: 0 },
      '1h': { totalEvents: 5000, badEvents: 0 },
    };
    const catastrophicSamples: SloWindowSamples = {
      '5m': { totalEvents: 1000, badEvents: 1000 },
      '1h': { totalEvents: 5000, badEvents: 5000 },
      '30m': { totalEvents: 2000, badEvents: 2000 },
      '6h': { totalEvents: 10000, badEvents: 10000 },
      '3d': { totalEvents: 50000, badEvents: 50000 },
    };

    const offClean = evaluateSloBurn(slo, catalog.burnWindows, cleanSamples, DISABLED_OPTS);
    const offCatastrophic = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      catastrophicSamples,
      DISABLED_OPTS
    );
    const unsetCatastrophic = evaluateSloBurn(slo, catalog.burnWindows, catastrophicSamples, {
      env: {},
      nowMs: FIXED_NOW_MS,
    });

    expect(offClean.enabled).toBe(false);
    expect(offClean.breaches).toEqual([]);
    expect(JSON.stringify(offClean)).toBe(JSON.stringify(offCatastrophic));
    expect(JSON.stringify(offClean)).toBe(JSON.stringify(unsetCatastrophic));

    const fleetClean: AllSlosBurnEvaluation = evaluateAllSlos(
      catalog,
      { voice_turn_g2g_latency: cleanSamples },
      DISABLED_OPTS
    );
    const fleetCatastrophic = evaluateAllSlos(
      catalog,
      { voice_turn_g2g_latency: catastrophicSamples },
      DISABLED_OPTS
    );
    expect(fleetClean.enabled).toBe(false);
    expect(fleetClean.breaches).toEqual([]);
    expect(fleetClean.evaluations).toEqual([]);
    expect(JSON.stringify(fleetClean)).toBe(JSON.stringify(fleetCatastrophic));
  });

  it('triggers 14.4x fast-burn page ONLY when BOTH 5m AND 1h reach >= 14.4x', () => {
    const slo = getSlo('voice_turn_g2g_latency'); // errorBudget = 0.01 -> 14.4x = 14.4% error rate
    // Both 5m and 1h at exactly 14.4x
    const bothHot = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      {
        '5m': { totalEvents: 1000, badEvents: 144 },
        '1h': { totalEvents: 1000, badEvents: 144 },
      },
      ENABLED_OPTS
    );
    expect(bothHot.highestSeverity).toBe('page');
    expect(bothHot.breaches.map((b: SloBurnBreach) => b.ruleId)).toEqual(['fast_burn']);
    expect(bothHot.breaches[0].shortBurnRate).toBe(14.4);
    expect(bothHot.breaches[0].longBurnRate).toBe(14.4);

    // Short-only spike (5m hot, 1h calm) must NOT page
    const shortSpikeOnly = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      {
        '5m': { totalEvents: 1000, badEvents: 250 },
        '1h': { totalEvents: 1000, badEvents: 20 },
      },
      ENABLED_OPTS
    );
    expect(shortSpikeOnly.breaches).toEqual([]);
    expect(shortSpikeOnly.highestSeverity).toBeNull();

    // Long-only tail (1h elevated, 5m recovered) must clear page immediately
    const longTailOnly = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      {
        '5m': { totalEvents: 1000, badEvents: 10 },
        '1h': { totalEvents: 1000, badEvents: 200 },
      },
      ENABLED_OPTS
    );
    expect(longTailOnly.breaches).toEqual([]);

    // Just below threshold (14.3x in both) must NOT page
    const justBelow = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      {
        '5m': { totalEvents: 1000, badEvents: 143 },
        '1h': { totalEvents: 1000, badEvents: 143 },
      },
      ENABLED_OPTS
    );
    expect(justBelow.breaches).toEqual([]);
  });

  it('triggers 6x medium-burn page ONLY when BOTH 30m AND 6h reach >= 6x', () => {
    const slo = getSlo('tts_gateway_reliability'); // errorBudget = 0.005 -> 6x = 3.0% error rate
    const mediumHit = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      {
        '30m': { totalEvents: 1000, badEvents: 30 },
        '6h': { totalEvents: 1000, badEvents: 30 },
      },
      ENABLED_OPTS
    );
    expect(mediumHit.highestSeverity).toBe('page');
    expect(mediumHit.breaches.map((b) => b.ruleId)).toEqual(['medium_burn']);

    const oneWindowOnly = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      {
        '30m': { totalEvents: 1000, badEvents: 50 },
        '6h': { totalEvents: 1000, badEvents: 29 },
      },
      ENABLED_OPTS
    );
    expect(oneWindowOnly.breaches).toEqual([]);
  });

  it('triggers 3x slow-burn ticket ONLY when BOTH 6h AND 3d reach >= 3x', () => {
    const slo = getSlo('ui_api_availability'); // errorBudget = 0.001 -> 3x = 0.3% error rate
    const slowHit = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      {
        '6h': { totalEvents: 10000, badEvents: 30 },
        '3d': { totalEvents: 10000, badEvents: 30 },
      },
      ENABLED_OPTS
    );
    expect(slowHit.highestSeverity).toBe('ticket');
    expect(slowHit.breaches.map((b) => b.ruleId)).toEqual(['slow_burn']);
    expect(slowHit.breaches[0].shortWindow).toBe('6h');
    expect(slowHit.breaches[0].longWindow).toBe('3d');

    const shortOnly = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      {
        '6h': { totalEvents: 10000, badEvents: 40 },
        '3d': { totalEvents: 10000, badEvents: 25 },
      },
      ENABLED_OPTS
    );
    expect(shortOnly.breaches).toEqual([]);
  });

  it('enforces low-volume minEvents guard for traffic SLIs while NEVER suppressing synthetic canary', () => {
    const trafficSlo = getSlo('voice_turn_g2g_latency'); // minEvents: short 20, long 100
    const lowVolumeTraffic = evaluateSloBurn(
      trafficSlo,
      catalog.burnWindows,
      {
        '5m': { totalEvents: 5, badEvents: 5 },
        '1h': { totalEvents: 50, badEvents: 50 },
      },
      ENABLED_OPTS
    );
    expect(lowVolumeTraffic.breaches).toEqual([]);
    const fastRule: WindowRuleEvaluation | undefined = lowVolumeTraffic.rules.find(
      (r) => r.ruleId === 'fast_burn'
    );
    expect(fastRule?.shortExceeded).toBe(true);
    expect(fastRule?.longExceeded).toBe(true);
    expect(fastRule?.suppressedReason).toBe(
      'insufficient_volume' satisfies NonNullable<WindowRuleEvaluation['suppressedReason']>
    );

    // Synthetic canary has bypassMinEventsGuard: true — 1 failing probe in both windows MUST page
    const canarySlo = getSlo('synthetic_canary_health');
    const canaryFail = evaluateSloBurn(
      canarySlo,
      catalog.burnWindows,
      {
        '5m': { totalEvents: 1, badEvents: 1 },
        '1h': { totalEvents: 2, badEvents: 1 },
      },
      ENABLED_OPTS
    );
    expect(canaryFail.highestSeverity).toBe('page');
    expect(canaryFail.breaches.map((b) => b.ruleId)).toEqual(['fast_burn']);
    expect(canaryFail.breaches[0].sloId).toBe('synthetic_canary_health');
  });

  it('handles zero denominator, remaining budget clamping, and NaN/negative/invalid input rejection', () => {
    const slo = getSlo('voice_call_completion');
    const zeroSample: WindowSample = { totalEvents: 0, badEvents: 0 };

    const zeroEval = evaluateSloBurn(
      slo,
      catalog.burnWindows,
      { '5m': zeroSample, '1h': zeroSample, '30d': zeroSample },
      ENABLED_OPTS
    );
    expect(zeroEval.breaches).toEqual([]);
    expect(zeroEval.remainingBudgetPercent).toBe(100);
    expect(zeroEval.rules.find((r) => r.ruleId === 'fast_burn')?.shortBurnRate).toBe(0);
    expect(zeroEval.rules.find((r) => r.ruleId === 'fast_burn')?.suppressedReason).toBe(
      'zero_denominator'
    );

    // Extreme error rate clamps remaining budget strictly to [0, 100]
    expect(
      computeRemainingBudgetPercent(slo, { '30d': { totalEvents: 1000, badEvents: 500 } })
    ).toBe(0);
    expect(computeRemainingBudgetPercent(slo, { '30d': { totalEvents: 1000, badEvents: 0 } })).toBe(
      100
    );
    expect(computeRemainingBudgetPercent(slo, {})).toBe(100);

    // NaN / Infinity / negative / fractional / badEvents > totalEvents / bad errorBudget rejected
    const invalidSamples: WindowSample[] = [
      { totalEvents: Number.NaN, badEvents: 0 },
      { totalEvents: 100, badEvents: Number.NaN },
      { totalEvents: -1, badEvents: 0 },
      { totalEvents: 10, badEvents: -1 },
      { totalEvents: 10, badEvents: 11 },
      { totalEvents: 10.5, badEvents: 1 },
    ];
    for (const bad of invalidSamples) {
      expect(() =>
        evaluateSloBurn(slo, catalog.burnWindows, { '5m': bad, '1h': bad }, ENABLED_OPTS)
      ).toThrow(RangeError);
    }
    expect(() =>
      evaluateSloBurn(
        { ...slo, errorBudget: 0 },
        catalog.burnWindows,
        { '5m': { totalEvents: 10, badEvents: 1 }, '1h': { totalEvents: 10, badEvents: 1 } },
        ENABLED_OPTS
      )
    ).toThrow(RangeError);
    expect(() =>
      evaluateSloBurn(
        { ...slo, errorBudget: 1 },
        catalog.burnWindows,
        { '5m': { totalEvents: 10, badEvents: 1 }, '1h': { totalEvents: 10, badEvents: 1 } },
        ENABLED_OPTS
      )
    ).toThrow(RangeError);
    expect(() =>
      evaluateSloBurn(
        slo,
        catalog.burnWindows,
        { '5m': { totalEvents: -5, badEvents: 0 } },
        ENABLED_OPTS
      )
    ).toThrow(RangeError);
  });

  it('evaluates full 6-SLI fleet in deterministic order with severity sorting and zero-PII canary', () => {
    const piiTokens = ['Sam Rivera', '555-0199', 'sam@example.com'];
    const taintedSample = {
      totalEvents: 1000,
      badEvents: 200,
      userName: piiTokens[0],
      phone: piiTokens[1],
      email: piiTokens[2],
    } as unknown as WindowSample;

    const stderrChunks: string[] = [];
    const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderrChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    });

    try {
      const fleet: AllSlosBurnEvaluation = evaluateAllSlos(
        catalog,
        {
          voice_turn_g2g_latency: { '5m': taintedSample, '1h': taintedSample },
          ui_api_availability: {
            '6h': { totalEvents: 10000, badEvents: 35 },
            '3d': { totalEvents: 10000, badEvents: 35 },
          },
        },
        ENABLED_OPTS
      );

      expect(fleet.enabled).toBe(true);
      expect(fleet.evaluations).toHaveLength(6);
      expect(fleet.highestSeverity).toBe('page');
      expect(fleet.breaches.map((b) => `${b.sloId}:${b.ruleId}:${b.severity}`)).toEqual([
        'voice_turn_g2g_latency:fast_burn:page',
        'ui_api_availability:slow_burn:ticket',
      ]);

      const serializedResult = JSON.stringify(fleet);
      const serializedLogs = stderrChunks.join('\n');
      expect(serializedLogs.length).toBeGreaterThan(0);
      expect(serializedLogs).toContain('slo-burn-rate');
      for (const token of piiTokens) {
        expect(serializedResult).not.toContain(token);
        expect(serializedLogs).not.toContain(token);
      }

      const evalSample: SloBurnEvaluation = fleet.evaluations[0];
      expect(evalSample.sloId).toBe('voice_turn_g2g_latency');
    } finally {
      writeSpy.mockRestore();
    }
  });
});

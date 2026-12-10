import { describe, expect, it } from 'vitest';

import {
  REQUIRED_BURN_RULE_IDS,
  REQUIRED_SLO_IDS,
  SloCatalogSchema,
  WINDOW_MINUTES,
  loadDefaultSloCatalog,
  parseSloCatalog,
} from '../slo-catalog.js';

import type {
  BurnRuleId,
  BurnSeverity,
  BurnWindowRule,
  SliType,
  SloCatalog,
  SloId,
  SloMinEvents,
  SloTarget,
  WindowKey,
} from '../slo-catalog.js';

describe('slo-catalog', () => {
  it('loads and validates evals/baselines/sre-slo-targets.json with all 6 SLIs and 3 burn windows', () => {
    const catalog: Readonly<SloCatalog> = loadDefaultSloCatalog();
    expect(SloCatalogSchema.safeParse(catalog).success).toBe(true);
    expect(catalog.version).toBe(1);
    expect(catalog.windowDays).toBe(30);

    const sloIds: SloId[] = catalog.slos.map((slo: SloTarget) => slo.id);
    expect(sloIds).toEqual([...REQUIRED_SLO_IDS]);

    const ruleIds: BurnRuleId[] = catalog.burnWindows.map((rule: BurnWindowRule) => rule.id);
    expect(ruleIds).toEqual([...REQUIRED_BURN_RULE_IDS]);

    const byId = new Map(catalog.slos.map((slo) => [slo.id, slo]));
    expect(byId.get('voice_turn_g2g_latency')?.target).toBe(0.99);
    expect(byId.get('voice_turn_g2g_latency')?.errorBudget).toBe(0.01);
    expect(byId.get('voice_call_completion')?.target).toBe(0.995);
    expect(byId.get('voice_call_completion')?.errorBudget).toBe(0.005);
    expect(byId.get('tts_gateway_reliability')?.target).toBe(0.995);
    expect(byId.get('llm_turn_reliability')?.target).toBe(0.995);
    expect(byId.get('synthetic_canary_health')?.target).toBe(0.99);
    expect(byId.get('synthetic_canary_health')?.bypassMinEventsGuard).toBe(true);
    expect(byId.get('ui_api_availability')?.target).toBe(0.999);
    expect(byId.get('ui_api_availability')?.errorBudget).toBe(0.001);

    for (const slo of catalog.slos) {
      const { sliType, minEvents } = slo;
      const typedSli: SliType = sliType;
      const typedMinEvents: SloMinEvents = minEvents;
      expect(['latency', 'availability', 'reliability', 'canary']).toContain(typedSli);
      expect(typedMinEvents.shortWindow).toBeGreaterThanOrEqual(1);
      expect(typedMinEvents.longWindow).toBeGreaterThanOrEqual(typedMinEvents.shortWindow);
      if (slo.id !== 'synthetic_canary_health') {
        expect(slo.bypassMinEventsGuard).toBe(false);
      }
    }
  });

  it('defines exact 14.4x 5m/1h, 6x 30m/6h, and 3x 6h/3d burn windows with severity', () => {
    const catalog = loadDefaultSloCatalog();
    const rulesById = new Map(catalog.burnWindows.map((rule) => [rule.id, rule]));

    const fast = rulesById.get('fast_burn');
    const medium = rulesById.get('medium_burn');
    const slow = rulesById.get('slow_burn');

    expect(fast).toMatchObject({
      burnRateThreshold: 14.4,
      shortWindow: '5m',
      shortWindowMinutes: WINDOW_MINUTES['5m'],
      longWindow: '1h',
      longWindowMinutes: WINDOW_MINUTES['1h'],
      severity: 'page' satisfies BurnSeverity,
    });
    expect(medium).toMatchObject({
      burnRateThreshold: 6,
      shortWindow: '30m',
      shortWindowMinutes: WINDOW_MINUTES['30m'],
      longWindow: '6h',
      longWindowMinutes: WINDOW_MINUTES['6h'],
      severity: 'page' satisfies BurnSeverity,
    });
    expect(slow).toMatchObject({
      burnRateThreshold: 3,
      shortWindow: '6h',
      shortWindowMinutes: WINDOW_MINUTES['6h'],
      longWindow: '3d',
      longWindowMinutes: WINDOW_MINUTES['3d'],
      severity: 'ticket' satisfies BurnSeverity,
    });

    const keys: WindowKey[] = ['5m', '30m', '1h', '6h', '3d', '30d'];
    expect(keys.map((k) => WINDOW_MINUTES[k])).toEqual([5, 30, 60, 360, 4320, 43200]);
  });

  it('returns deeply immutable frozen catalog output', () => {
    const catalog = loadDefaultSloCatalog();
    expect(Object.isFrozen(catalog)).toBe(true);
    expect(Object.isFrozen(catalog.burnWindows)).toBe(true);
    expect(Object.isFrozen(catalog.burnWindows[0])).toBe(true);
    expect(Object.isFrozen(catalog.slos)).toBe(true);
    expect(Object.isFrozen(catalog.slos[0])).toBe(true);
    expect(Object.isFrozen(catalog.slos[0].minEvents)).toBe(true);

    expect(() => {
      (catalog as { windowDays: number }).windowDays = 7;
    }).toThrow(TypeError);
    expect(() => {
      (catalog.slos as SloTarget[]).pop();
    }).toThrow(TypeError);
    expect(() => {
      (catalog.slos[0].minEvents as { shortWindow: number }).shortWindow = 999;
    }).toThrow(TypeError);
  });

  it('rejects malformed catalogs with mismatched budgets, bad windows, duplicates, or extra keys', () => {
    const baseline = JSON.parse(JSON.stringify(loadDefaultSloCatalog())) as {
      version: number;
      about: string;
      windowDays: number;
      burnWindows: Array<Record<string, unknown>>;
      slos: Array<Record<string, unknown>>;
    };

    const badBudget = structuredClone(baseline);
    badBudget.slos[0].errorBudget = 0.05;
    expect(() => parseSloCatalog(badBudget)).toThrow(/errorBudget/);

    const missingSlo = structuredClone(baseline);
    missingSlo.slos.pop();
    expect(() => parseSloCatalog(missingSlo)).toThrow();

    const duplicateSlo = structuredClone(baseline);
    duplicateSlo.slos[5] = structuredClone(duplicateSlo.slos[0]);
    expect(() => parseSloCatalog(duplicateSlo)).toThrow(/Duplicate|Missing/);

    const invertedWindow = structuredClone(baseline);
    invertedWindow.burnWindows[0].shortWindow = '1h';
    invertedWindow.burnWindows[0].shortWindowMinutes = 60;
    invertedWindow.burnWindows[0].longWindow = '5m';
    invertedWindow.burnWindows[0].longWindowMinutes = 5;
    expect(() => parseSloCatalog(invertedWindow)).toThrow(/strictly less/);

    const badWindowMinutes = structuredClone(baseline);
    badWindowMinutes.burnWindows[0].shortWindowMinutes = 10;
    expect(() => parseSloCatalog(badWindowMinutes)).toThrow(/must match/);

    const badMinEvents = structuredClone(baseline);
    badMinEvents.slos[0].minEvents = { shortWindow: 200, longWindow: 100 };
    expect(() => parseSloCatalog(badMinEvents)).toThrow(/minEvents\.shortWindow/);

    const extraKey = { ...structuredClone(baseline), unexpectedField: true };
    expect(() => parseSloCatalog(extraKey)).toThrow();
  });
});

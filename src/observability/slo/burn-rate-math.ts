/**
 * Pure burn-rate math, sample validation, and single-rule evaluation helpers
 * for multi-window SLO error-budget alerting.
 *
 * @module observability/slo/burn-rate-math
 */
import { WINDOW_MINUTES } from './slo-catalog.js';

import type {
  BurnRuleId,
  BurnSeverity,
  BurnWindowRule,
  SloId,
  SloTarget,
  WindowKey,
} from './slo-catalog.js';

const BURN_RATE_EPSILON = 1e-9;
const MINUTES_PER_DAY = 1440;

export const SEVERITY_RANK: Readonly<Record<BurnSeverity, number>> = {
  page: 2,
  ticket: 1,
};

const WINDOW_KEYS_LONGEST_FIRST: readonly WindowKey[] = ['30d', '3d', '6h', '1h', '30m', '5m'];

export interface WindowSample {
  readonly totalEvents: number;
  readonly badEvents: number;
}

export type SloWindowSamples = Readonly<Partial<Record<WindowKey, WindowSample>>>;

export type SuppressionReason = 'zero_denominator' | 'insufficient_volume' | 'missing_window';

export interface WindowRuleEvaluation {
  readonly ruleId: BurnRuleId;
  readonly severity: BurnSeverity;
  readonly burnRateThreshold: number;
  readonly shortWindow: WindowKey;
  readonly longWindow: WindowKey;
  readonly shortBurnRate: number;
  readonly longBurnRate: number;
  readonly shortTotalEvents: number;
  readonly shortBadEvents: number;
  readonly longTotalEvents: number;
  readonly longBadEvents: number;
  readonly shortExceeded: boolean;
  readonly longExceeded: boolean;
  readonly breached: boolean;
  readonly suppressedReason: SuppressionReason | null;
}

function roundMetric(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function pickHigherSeverity(
  a: BurnSeverity | null,
  b: BurnSeverity | null
): BurnSeverity | null {
  if (a === null) return b;
  if (b === null) return a;
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

function assertValidSample(sample: WindowSample, label: string): void {
  const { totalEvents, badEvents } = sample;
  if (!Number.isFinite(totalEvents) || !Number.isInteger(totalEvents) || totalEvents < 0) {
    throw new RangeError(`${label}.totalEvents must be a non-negative finite integer`);
  }
  if (!Number.isFinite(badEvents) || !Number.isInteger(badEvents) || badEvents < 0) {
    throw new RangeError(`${label}.badEvents must be a non-negative finite integer`);
  }
  if (badEvents > totalEvents) {
    throw new RangeError(`${label}.badEvents cannot exceed totalEvents`);
  }
}

export function validateSamples(samples: SloWindowSamples, sloId: SloId): void {
  for (const key of WINDOW_KEYS_LONGEST_FIRST) {
    const sample = samples[key];
    if (sample !== undefined) {
      assertValidSample(sample, `${sloId}.${key}`);
    }
  }
}

/**
 * Computes error-budget burn rate for a single measurement window.
 * Returns `0` when `totalEvents === 0` (zero-denominator safe).
 */
export function computeBurnRate(sample: WindowSample, errorBudget: number): number {
  assertValidSample(sample, 'sample');
  if (!Number.isFinite(errorBudget) || errorBudget <= 0 || errorBudget >= 1) {
    throw new RangeError('errorBudget must be a finite number strictly between 0 and 1');
  }
  if (sample.totalEvents === 0) {
    return 0;
  }
  return roundMetric(sample.badEvents / sample.totalEvents / errorBudget);
}

/**
 * Computes remaining 30-day SLO error budget percentage clamped to `[0, 100]`.
 * Uses `30d` sample directly when present; otherwise scales the longest
 * available window proportionally to `slo.windowDays`.
 */
export function computeRemainingBudgetPercent(slo: SloTarget, samples: SloWindowSamples): number {
  validateSamples(samples, slo.id);
  const fullWindowMinutes = slo.windowDays * MINUTES_PER_DAY;
  for (const key of WINDOW_KEYS_LONGEST_FIRST) {
    const sample = samples[key];
    if (sample === undefined) continue;
    if (sample.totalEvents === 0) return 100;
    const burnRate = sample.badEvents / sample.totalEvents / slo.errorBudget;
    const consumedFraction = burnRate * (WINDOW_MINUTES[key] / fullWindowMinutes);
    return roundMetric(clamp((1 - consumedFraction) * 100, 0, 100));
  }
  return 100;
}

function resolveSuppressionReason(
  slo: SloTarget,
  shortSample: WindowSample,
  longSample: WindowSample
): SuppressionReason | null {
  if (shortSample.totalEvents === 0 || longSample.totalEvents === 0) {
    return 'zero_denominator';
  }
  if (slo.bypassMinEventsGuard) {
    return null;
  }
  if (
    shortSample.totalEvents < slo.minEvents.shortWindow ||
    longSample.totalEvents < slo.minEvents.longWindow
  ) {
    return 'insufficient_volume';
  }
  return null;
}

function buildMissingWindowEvaluation(
  rule: BurnWindowRule,
  shortSample: WindowSample | undefined,
  longSample: WindowSample | undefined
): WindowRuleEvaluation {
  return {
    ruleId: rule.id,
    severity: rule.severity,
    burnRateThreshold: rule.burnRateThreshold,
    shortWindow: rule.shortWindow,
    longWindow: rule.longWindow,
    shortBurnRate: 0,
    longBurnRate: 0,
    shortTotalEvents: shortSample?.totalEvents ?? 0,
    shortBadEvents: shortSample?.badEvents ?? 0,
    longTotalEvents: longSample?.totalEvents ?? 0,
    longBadEvents: longSample?.badEvents ?? 0,
    shortExceeded: false,
    longExceeded: false,
    breached: false,
    suppressedReason: 'missing_window',
  };
}

/** Evaluates one short/long burn-rate window pair with volume & dual-window guards. */
export function evaluateWindowRule(
  slo: SloTarget,
  rule: BurnWindowRule,
  samples: SloWindowSamples
): WindowRuleEvaluation {
  const shortSample = samples[rule.shortWindow];
  const longSample = samples[rule.longWindow];
  if (shortSample === undefined || longSample === undefined) {
    return buildMissingWindowEvaluation(rule, shortSample, longSample);
  }

  const shortBurnRate = computeBurnRate(shortSample, slo.errorBudget);
  const longBurnRate = computeBurnRate(longSample, slo.errorBudget);
  const shortExceeded = shortBurnRate + BURN_RATE_EPSILON >= rule.burnRateThreshold;
  const longExceeded = longBurnRate + BURN_RATE_EPSILON >= rule.burnRateThreshold;
  const suppressedReason = resolveSuppressionReason(slo, shortSample, longSample);

  return {
    ruleId: rule.id,
    severity: rule.severity,
    burnRateThreshold: rule.burnRateThreshold,
    shortWindow: rule.shortWindow,
    longWindow: rule.longWindow,
    shortBurnRate,
    longBurnRate,
    shortTotalEvents: shortSample.totalEvents,
    shortBadEvents: shortSample.badEvents,
    longTotalEvents: longSample.totalEvents,
    longBadEvents: longSample.badEvents,
    shortExceeded,
    longExceeded,
    breached: suppressedReason === null && shortExceeded && longExceeded,
    suppressedReason,
  };
}

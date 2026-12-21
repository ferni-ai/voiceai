/**
 * Real-time per-session and monthly per-user USD Compute-Budget Governor.
 *
 * Unifies metering on finops-prices.ts rates (audio/STT, LLM tokens, TTS chars,
 * LiveKit transport, TEE, and Dreaming runs) and dynamically throttles Heartbeat K
 * (3 -> 1 -> 0), Dreaming cadence (nightly -> weekly -> paused), and System-2 tier
 * to preserve >= 70% gross margin with ZERO hard call drops.
 *
 * Pure/injectable store port with zero module-level per-caller mutable state.
 * Strict flag-off parity: COMPUTE_BUDGET_GOVERNOR=off returns uncapped defaults.
 *
 * @module services/finops/compute-budget-governor
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger, type FallbackLogger } from '../../utils/safe-logger.js';
import {
  calculateMonthlyComputeBudget,
  type MonthlyComputeBudget,
} from '../billing/tier-entitlements.js';
import {
  buildPassThroughDecision,
  computeDecision,
  selectBand,
  utcPeriodKey,
  type ComputeBudgetRecord,
  type ComputeBudgetStore,
  type GovernorSubject,
  type ThrottleBand,
  type ThrottleDecision,
} from './compute-budget-bands.js';
import {
  meterUsageCost,
  type ComputeCostBreakdown,
  type ComputeUsageEvent,
} from './compute-budget-pricing.js';

export type { ComputeBudgetStore, ThrottleDecision } from './compute-budget-bands.js';
export type { ComputeUsageEvent } from './compute-budget-pricing.js';
export { meterUsageCost } from './compute-budget-pricing.js';

export interface ComputeBudgetGovernorOptions {
  readonly store?: ComputeBudgetStore;
  readonly env?: Env;
  readonly now?: () => number;
  readonly logger?: FallbackLogger;
}

export interface ComputeBudgetGovernor {
  readonly isEnabled: () => boolean;
  readonly evaluatePolicy: (subject: GovernorSubject) => ThrottleDecision;
  readonly recordUsage: (subject: GovernorSubject, event: ComputeUsageEvent) => ThrottleDecision;
  readonly meterEvent: (event: ComputeUsageEvent) => ComputeCostBreakdown;
}

const MAX_TRACKED_SESSIONS_PER_ACCOUNT = 64;

function trimSessionSpendMap(
  current: Readonly<Record<string, number>>,
  sessionKey: string,
  nextValue: number
): Record<string, number> {
  const entries = Object.entries(current).filter(([key]) => key !== sessionKey);
  entries.push([sessionKey, nextValue]);
  const kept =
    entries.length > MAX_TRACKED_SESSIONS_PER_ACCOUNT
      ? entries.slice(entries.length - MAX_TRACKED_SESSIONS_PER_ACCOUNT)
      : entries;
  return Object.fromEntries(kept);
}

function logBandTransition(
  log: FallbackLogger,
  previousBand: ThrottleBand,
  decision: ThrottleDecision
): void {
  log.info(
    {
      tier: decision.tier,
      periodKey: decision.periodKey,
      previousBand,
      band: decision.band,
      heartbeatK: decision.heartbeatK,
      dreamingCadence: decision.dreamingCadence,
      system2Tier: decision.system2Tier,
      utilizationPct: Math.round(decision.utilizationRatio * 1000) / 10,
      projectedMarginPct: Math.round(decision.projectedGrossMargin * 1000) / 10,
      hardDropCall: decision.hardDropCall,
    },
    'Compute budget band transition'
  );
}

function budgetForSubject(subject: GovernorSubject): MonthlyComputeBudget {
  return calculateMonthlyComputeBudget({
    tier: subject.tier,
    billingCycle: subject.billingCycle,
    familyAddonSeats: subject.familyAddonSeats,
  });
}

function applyUsageUpdate(params: {
  readonly store: ComputeBudgetStore;
  readonly log: FallbackLogger;
  readonly subject: GovernorSubject;
  readonly event: ComputeUsageEvent;
  readonly timestampMs: number;
}): ThrottleDecision {
  const { store, log, subject, event, timestampMs } = params;
  const periodKey = utcPeriodKey(timestampMs);
  const budget = budgetForSubject(subject);
  const breakdown = meterUsageCost(event);
  const existing = store.getRecord(subject.accountKey, periodKey);
  const priorMonthly = existing?.monthlySpendUsd ?? 0;
  const priorSession = existing?.sessionSpendBySession[subject.sessionKey] ?? 0;
  const priorBand = selectBand(
    budget.perSeatComputeCeilingUsd > 0 ? priorMonthly / budget.perSeatComputeCeilingUsd : 1
  );

  const nextMonthly = priorMonthly + breakdown.totalUsd;
  const nextSession = priorSession + breakdown.totalUsd;
  store.saveRecord({
    accountKey: subject.accountKey,
    periodKey,
    monthlySpendUsd: nextMonthly,
    sessionSpendBySession: trimSessionSpendMap(
      existing?.sessionSpendBySession ?? {},
      subject.sessionKey,
      nextSession
    ),
    lastActiveAtMs: timestampMs,
  });

  const decision = computeDecision({
    subject,
    budget,
    periodKey,
    sessionSpendUsd: nextSession,
    monthlySpendUsd: nextMonthly,
    lastEventCostUsd: breakdown.totalUsd,
  });
  if (decision.band !== priorBand || decision.band === 'floor') {
    logBandTransition(log, priorBand, decision);
  }
  return decision;
}

/** Create an isolated in-memory store instance (zero module-level mutable state). */
export function createInMemoryComputeBudgetStore(): ComputeBudgetStore {
  const records = new Map<string, ComputeBudgetRecord>();
  const keyOf = (accountKey: string, periodKey: string): string => `${accountKey}::${periodKey}`;

  return {
    getRecord: (accountKey: string, periodKey: string): ComputeBudgetRecord | undefined =>
      records.get(keyOf(accountKey, periodKey)),
    saveRecord: (record: ComputeBudgetRecord): void => {
      records.set(keyOf(record.accountKey, record.periodKey), record);
    },
  };
}

/** Create an instance-scoped Compute Budget Governor with injected dependencies. */
export function createComputeBudgetGovernor(
  options: ComputeBudgetGovernorOptions = {}
): ComputeBudgetGovernor {
  const store = options.store ?? createInMemoryComputeBudgetStore();
  const env = options.env ?? process.env;
  const now = options.now ?? ((): number => Date.now());
  const log = options.logger ?? createLogger({ module: 'ComputeBudgetGovernor' });

  const isEnabled = (): boolean => flagOn('COMPUTE_BUDGET_GOVERNOR', env);

  const evaluatePolicy = (subject: GovernorSubject): ThrottleDecision => {
    const periodKey = utcPeriodKey(now());
    const budget = budgetForSubject(subject);
    if (!isEnabled()) {
      return buildPassThroughDecision(budget, periodKey);
    }
    const existing = store.getRecord(subject.accountKey, periodKey);
    return computeDecision({
      subject,
      budget,
      periodKey,
      sessionSpendUsd: existing?.sessionSpendBySession[subject.sessionKey] ?? 0,
      monthlySpendUsd: existing?.monthlySpendUsd ?? 0,
      lastEventCostUsd: 0,
    });
  };

  const recordUsage = (subject: GovernorSubject, event: ComputeUsageEvent): ThrottleDecision => {
    const timestampMs = now();
    if (!isEnabled()) {
      return buildPassThroughDecision(budgetForSubject(subject), utcPeriodKey(timestampMs));
    }
    return applyUsageUpdate({ store, log, subject, event, timestampMs });
  };

  return {
    isEnabled,
    evaluatePolicy,
    recordUsage,
    meterEvent: meterUsageCost,
  };
}

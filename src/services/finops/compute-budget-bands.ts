/**
 * Pure throttle-band types and policy evaluation for the Compute Budget Governor.
 *
 * Maps monthly USD utilization + inactivity onto Heartbeat concurrency (K = 3 -> 1 -> 0),
 * Dreaming cadence (nightly -> weekly -> paused), System-2 tier, and model tier while
 * guaranteeing zero hard call drops (hardDropCall: false).
 *
 * @module services/finops/compute-budget-bands
 */

import type { SubscriptionTier } from '../../types/subscription.js';
import {
  getTierEntitlement,
  type BillingCycle,
  type DreamingCadence,
  type HeartbeatConcurrency,
  type HorizonTierId,
  type MonthlyComputeBudget,
  type System2Tier,
} from '../billing/tier-entitlements.js';

export type ThrottleBand = 'normal' | 'conserve' | 'tight' | 'floor';
type RecommendedLlmModel = 'gemini-3.5-flash' | 'gemini-3.5-flash-lite';
type TtsBudgetMode = 'full' | 'concise' | 'minimal' | 'on_device';

export interface ComputeBudgetRecord {
  readonly accountKey: string;
  readonly periodKey: string;
  readonly monthlySpendUsd: number;
  readonly sessionSpendBySession: Readonly<Record<string, number>>;
  readonly lastActiveAtMs: number;
}

export interface ComputeBudgetStore {
  readonly getRecord: (accountKey: string, periodKey: string) => ComputeBudgetRecord | undefined;
  readonly saveRecord: (record: ComputeBudgetRecord) => void;
}

export interface GovernorSubject {
  readonly accountKey: string;
  readonly sessionKey: string;
  readonly tier: HorizonTierId | SubscriptionTier;
  readonly billingCycle?: BillingCycle;
  readonly familyAddonSeats?: number;
  readonly daysSinceLastActive?: number;
}

export interface ThrottleDecision {
  readonly governorActive: boolean;
  readonly tier: HorizonTierId;
  readonly periodKey: string;
  readonly band: ThrottleBand;
  readonly heartbeatK: HeartbeatConcurrency;
  readonly dreamingCadence: DreamingCadence;
  readonly system2Tier: System2Tier;
  readonly recommendedLlmModel: RecommendedLlmModel;
  readonly ttsBudgetMode: TtsBudgetMode;
  readonly allowTeeOffload: boolean;
  readonly hardDropCall: false;
  readonly sessionSpendUsd: number;
  readonly monthlySpendUsd: number;
  readonly budgetCeilingUsd: number;
  readonly remainingBudgetUsd: number;
  readonly utilizationRatio: number;
  readonly projectedGrossMargin: number;
  readonly lastEventCostUsd: number;
}

const BAND_THRESHOLDS = {
  conserve: 0.55,
  tight: 0.8,
  floor: 0.95,
} as const;

const INACTIVE_WEEKLY_DAYS = 14;
const INACTIVE_PAUSED_DAYS = 30;

/** Format a UTC YYYY-MM billing period key from epoch milliseconds. */
export function utcPeriodKey(timestampMs: number): string {
  const date = new Date(timestampMs);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/** Map monthly utilization ratio onto the active throttle band. */
export function selectBand(utilizationRatio: number): ThrottleBand {
  if (utilizationRatio >= BAND_THRESHOLDS.floor) return 'floor';
  if (utilizationRatio >= BAND_THRESHOLDS.tight) return 'tight';
  if (utilizationRatio >= BAND_THRESHOLDS.conserve) return 'conserve';
  return 'normal';
}

function clampHeartbeatK(band: ThrottleBand, tierMaxK: HeartbeatConcurrency): HeartbeatConcurrency {
  if (band === 'tight' || band === 'floor') return 0;
  if (band === 'conserve') return tierMaxK === 0 ? 0 : 1;
  return tierMaxK;
}

function clampSystem2Tier(band: ThrottleBand, tierMax: System2Tier): System2Tier {
  if (band === 'floor') return 'off';
  if (band === 'tight') return tierMax === 'off' ? 'off' : 'lite';
  if (band === 'conserve') {
    if (tierMax === 'full') return 'standard';
    if (tierMax === 'standard') return 'lite';
    return tierMax;
  }
  return tierMax;
}

function resolveDreamingCadence(
  band: ThrottleBand,
  tierDefault: DreamingCadence,
  daysSinceLastActive: number
): DreamingCadence {
  if (band === 'tight' || band === 'floor' || daysSinceLastActive >= INACTIVE_PAUSED_DAYS) {
    return 'paused';
  }
  if (band === 'conserve' || daysSinceLastActive >= INACTIVE_WEEKLY_DAYS) {
    return 'weekly';
  }
  return tierDefault;
}

function resolveTtsBudgetMode(band: ThrottleBand): TtsBudgetMode {
  if (band === 'floor') return 'on_device';
  if (band === 'tight') return 'minimal';
  if (band === 'conserve') return 'concise';
  return 'full';
}

/** Build the uncapped pass-through decision used when COMPUTE_BUDGET_GOVERNOR=off. */
export function buildPassThroughDecision(
  budget: MonthlyComputeBudget,
  periodKey: string
): ThrottleDecision {
  return {
    governorActive: false,
    tier: budget.tier,
    periodKey,
    band: 'normal',
    heartbeatK: 3,
    dreamingCadence: 'nightly',
    system2Tier: 'full',
    recommendedLlmModel: 'gemini-3.5-flash',
    ttsBudgetMode: 'full',
    allowTeeOffload: true,
    hardDropCall: false,
    sessionSpendUsd: 0,
    monthlySpendUsd: 0,
    budgetCeilingUsd: budget.perSeatComputeCeilingUsd,
    remainingBudgetUsd: budget.perSeatComputeCeilingUsd,
    utilizationRatio: 0,
    projectedGrossMargin: budget.totalMonthlyRevenueUsd > 0 ? 1 : 0,
    lastEventCostUsd: 0,
  };
}

/** Compute the active throttle decision for a subject's current spend snapshot. */
export function computeDecision(params: {
  readonly subject: GovernorSubject;
  readonly budget: MonthlyComputeBudget;
  readonly periodKey: string;
  readonly sessionSpendUsd: number;
  readonly monthlySpendUsd: number;
  readonly lastEventCostUsd: number;
}): ThrottleDecision {
  const { subject, budget, periodKey, sessionSpendUsd, monthlySpendUsd, lastEventCostUsd } = params;
  const spec = getTierEntitlement(budget.tier);
  const ceilingUsd = budget.perSeatComputeCeilingUsd;
  const utilizationRatio = ceilingUsd > 0 ? monthlySpendUsd / ceilingUsd : 1;
  const band = selectBand(utilizationRatio);
  const inactivityDays = Math.max(0, subject.daysSinceLastActive ?? 0);
  const perSeatRevenueUsd =
    budget.totalSeats > 0 ? budget.totalMonthlyRevenueUsd / budget.totalSeats : 0;

  return {
    governorActive: true,
    tier: budget.tier,
    periodKey,
    band,
    heartbeatK: clampHeartbeatK(band, spec.maxHeartbeatK),
    dreamingCadence: resolveDreamingCadence(band, spec.defaultDreamingCadence, inactivityDays),
    system2Tier: clampSystem2Tier(band, spec.maxSystem2Tier),
    recommendedLlmModel: band === 'normal' ? 'gemini-3.5-flash' : 'gemini-3.5-flash-lite',
    ttsBudgetMode: resolveTtsBudgetMode(band),
    allowTeeOffload: band === 'normal' || band === 'conserve',
    hardDropCall: false,
    sessionSpendUsd,
    monthlySpendUsd,
    budgetCeilingUsd: ceilingUsd,
    remainingBudgetUsd: Math.max(0, ceilingUsd - monthlySpendUsd),
    utilizationRatio,
    projectedGrossMargin:
      perSeatRevenueUsd > 0 ? (perSeatRevenueUsd - monthlySpendUsd) / perSeatRevenueUsd : 0,
    lastEventCostUsd,
  };
}

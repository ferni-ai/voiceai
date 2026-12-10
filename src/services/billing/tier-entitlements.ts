/**
 * Value-aligned tier entitlements and per-seat compute ceilings.
 *
 * Replaces uncapped $9.99/mo family-shareable unlimited assumptions with:
 * - free: bounded trial/voice minutes and tight monthly compute cap
 * - core: Core Companion tier ($12.99/mo) with >= 70% gross-margin compute ceiling
 * - pro: Pro Life-Board tier ($24.99/mo, in the $19.99-$29.99/mo band) with >= 70% floor
 * - Per-seat family add-on compute budget multipliers (explicitly bounded per seat)
 *
 * Pure lookup and calculator module with zero mutable state.
 *
 * @module services/billing/tier-entitlements
 */

import type { SubscriptionTier } from '../../types/subscription.js';

export type HorizonTierId = 'free' | 'core' | 'pro';
export type BillingCycle = 'monthly' | 'annual';
export type HeartbeatConcurrency = 0 | 1 | 3;
export type DreamingCadence = 'nightly' | 'weekly' | 'paused';
export type System2Tier = 'full' | 'standard' | 'lite' | 'off';

export interface TierEntitlementSpec {
  readonly id: HorizonTierId;
  readonly displayName: string;
  readonly legacyTier: SubscriptionTier;
  readonly monthlyPriceUsd: number;
  readonly annualPriceUsd: number;
  readonly includedVoiceMinutesPerMonth: number;
  readonly maxSessionMinutes: number | null;
  readonly monthlyComputeCeilingUsd: number;
  readonly grossMarginFloor: number;
  readonly maxHeartbeatK: HeartbeatConcurrency;
  readonly defaultDreamingCadence: DreamingCadence;
  readonly maxSystem2Tier: System2Tier;
  readonly familyShareable: false;
  readonly maxFamilySeats: number;
  readonly familySeatBudgetMultiplier: number;
}

export interface ComputeBudgetInput {
  readonly tier: HorizonTierId | SubscriptionTier;
  readonly billingCycle?: BillingCycle;
  readonly familyAddonSeats?: number;
}

export interface MonthlyComputeBudget {
  readonly tier: HorizonTierId;
  readonly billingCycle: BillingCycle;
  readonly baseMonthlyRevenueUsd: number;
  readonly familyAddonSeats: number;
  readonly familyAddonRevenueUsd: number;
  readonly totalMonthlyRevenueUsd: number;
  readonly totalComputeCeilingUsd: number;
  readonly perSeatComputeCeilingUsd: number;
  readonly totalSeats: number;
  readonly grossMarginFloor: number;
  readonly isFamilyBounded: true;
}

/** Minimum gross margin floor preserved for every paid tier and family add-on configuration. */
export const GROSS_MARGIN_FLOOR = 0.7;

/** Hard upper bound on add-on family seats per household (never unbounded sharing). */
export const MAX_FAMILY_SEAT_ADDONS = 5;

/** Monthly price per explicitly added family seat add-on (USD). */
export const FAMILY_SEAT_ADDON_PRICE_USD = 7.99;

/** StoreKit SKU catalog aligned with apps/ios-native/Ferni.storekit. */
export const HORIZON_STOREKIT_SKUS = {
  coreMonthly: 'com.ferni.subscription.core.monthly',
  coreYearly: 'com.ferni.subscription.core.yearly',
  proMonthly: 'com.ferni.subscription.pro.monthly',
  proYearly: 'com.ferni.subscription.pro.yearly',
  familySeatMonthly: 'com.ferni.addon.family_seat.monthly',
} as const;

export const TIER_ENTITLEMENTS: Readonly<Record<HorizonTierId, TierEntitlementSpec>> = {
  free: {
    id: 'free',
    displayName: 'Community (Free)',
    legacyTier: 'free',
    monthlyPriceUsd: 0,
    annualPriceUsd: 0,
    includedVoiceMinutesPerMonth: 120,
    maxSessionMinutes: 7,
    monthlyComputeCeilingUsd: 0.75,
    grossMarginFloor: 0,
    maxHeartbeatK: 1,
    defaultDreamingCadence: 'weekly',
    maxSystem2Tier: 'lite',
    familyShareable: false,
    maxFamilySeats: 0,
    familySeatBudgetMultiplier: 0,
  },
  core: {
    id: 'core',
    displayName: 'Core Companion',
    legacyTier: 'friend',
    monthlyPriceUsd: 12.99,
    annualPriceUsd: 129.99,
    includedVoiceMinutesPerMonth: 900,
    maxSessionMinutes: null,
    monthlyComputeCeilingUsd: 3.89,
    grossMarginFloor: GROSS_MARGIN_FLOOR,
    maxHeartbeatK: 3,
    defaultDreamingCadence: 'nightly',
    maxSystem2Tier: 'standard',
    familyShareable: false,
    maxFamilySeats: MAX_FAMILY_SEAT_ADDONS,
    familySeatBudgetMultiplier: 0.6,
  },
  pro: {
    id: 'pro',
    displayName: 'Pro Life-Board',
    legacyTier: 'partner',
    monthlyPriceUsd: 24.99,
    annualPriceUsd: 249.99,
    includedVoiceMinutesPerMonth: 2400,
    maxSessionMinutes: null,
    monthlyComputeCeilingUsd: 7.49,
    grossMarginFloor: GROSS_MARGIN_FLOOR,
    maxHeartbeatK: 3,
    defaultDreamingCadence: 'nightly',
    maxSystem2Tier: 'full',
    familyShareable: false,
    maxFamilySeats: MAX_FAMILY_SEAT_ADDONS,
    familySeatBudgetMultiplier: 0.65,
  },
} as const;

const LEGACY_TO_HORIZON: Readonly<Record<SubscriptionTier, HorizonTierId>> = {
  free: 'free',
  friend: 'core',
  partner: 'pro',
};

function floorCents(amountUsd: number): number {
  return Math.floor(Math.max(0, amountUsd) * 100) / 100;
}

function roundMicroUsd(amountUsd: number): number {
  return Math.floor(Math.max(0, amountUsd) * 10_000) / 10_000;
}

/** Map either a Horizon tier ID or a legacy SubscriptionTier into a canonical HorizonTierId. */
export function resolveHorizonTier(tier: HorizonTierId | SubscriptionTier): HorizonTierId {
  if (tier === 'free' || tier === 'core' || tier === 'pro') {
    return tier;
  }
  return LEGACY_TO_HORIZON[tier];
}

/** Return the immutable entitlement specification for a Horizon or legacy tier. */
export function getTierEntitlement(tier: HorizonTierId | SubscriptionTier): TierEntitlementSpec {
  return TIER_ENTITLEMENTS[resolveHorizonTier(tier)];
}

/**
 * Calculate the monthly USD compute ceiling and per-seat allocation for a tier.
 *
 * Paid tiers (with or without family seat add-ons) are mathematically clamped so
 * `(totalMonthlyRevenueUsd - totalComputeCeilingUsd) / totalMonthlyRevenueUsd >= grossMarginFloor`.
 */
export function calculateMonthlyComputeBudget(input: ComputeBudgetInput): MonthlyComputeBudget {
  const spec = getTierEntitlement(input.tier);
  const billingCycle: BillingCycle = input.billingCycle ?? 'monthly';
  const rawSeats = input.familyAddonSeats ?? 0;
  const requestedSeats = Number.isFinite(rawSeats) ? Math.floor(rawSeats) : 0;
  const familyAddonSeats = Math.min(Math.max(0, requestedSeats), spec.maxFamilySeats);
  const totalSeats = 1 + familyAddonSeats;

  const baseMonthlyRevenueUsd =
    billingCycle === 'annual' ? roundMicroUsd(spec.annualPriceUsd / 12) : spec.monthlyPriceUsd;
  const familyAddonRevenueUsd = roundMicroUsd(familyAddonSeats * FAMILY_SEAT_ADDON_PRICE_USD);
  const totalMonthlyRevenueUsd = roundMicroUsd(baseMonthlyRevenueUsd + familyAddonRevenueUsd);

  if (spec.id === 'free') {
    return {
      tier: 'free',
      billingCycle,
      baseMonthlyRevenueUsd: 0,
      familyAddonSeats: 0,
      familyAddonRevenueUsd: 0,
      totalMonthlyRevenueUsd: 0,
      totalComputeCeilingUsd: spec.monthlyComputeCeilingUsd,
      perSeatComputeCeilingUsd: spec.monthlyComputeCeilingUsd,
      totalSeats: 1,
      grossMarginFloor: 0,
      isFamilyBounded: true,
    };
  }

  const maxAllowedAtMarginUsd = floorCents(totalMonthlyRevenueUsd * (1 - spec.grossMarginFloor));
  const perSeatAddonCeilingUsd = floorCents(
    FAMILY_SEAT_ADDON_PRICE_USD * (1 - spec.grossMarginFloor) * spec.familySeatBudgetMultiplier
  );
  const uncappedSumUsd = roundMicroUsd(
    spec.monthlyComputeCeilingUsd + familyAddonSeats * perSeatAddonCeilingUsd
  );
  const totalComputeCeilingUsd = Math.min(uncappedSumUsd, maxAllowedAtMarginUsd);
  const perSeatComputeCeilingUsd = floorCents(totalComputeCeilingUsd / totalSeats);

  return {
    tier: spec.id,
    billingCycle,
    baseMonthlyRevenueUsd,
    familyAddonSeats,
    familyAddonRevenueUsd,
    totalMonthlyRevenueUsd,
    totalComputeCeilingUsd,
    perSeatComputeCeilingUsd,
    totalSeats,
    grossMarginFloor: spec.grossMarginFloor,
    isFamilyBounded: true,
  };
}

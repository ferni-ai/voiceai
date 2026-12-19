/**
 * Marketplace Billing System
 *
 * Handles usage tracking, quota enforcement, and revenue share for
 * marketplace tools and agents.
 *
 * Features:
 * - Usage metering (executions, time, data transfer)
 * - Quota enforcement (free tier limits)
 * - Revenue share calculation
 * - Stripe integration (planned)
 *
 * Pricing models:
 * - Free: Limited executions, basic features
 * - Pay-per-use: Per execution pricing
 * - Subscription: Monthly/yearly plans
 * - Revenue share: Platform takes 20% of publisher revenue
 */

import { getLogger } from '../../utils/safe-logger.js';
import type { MarketplaceId, Pricing, TenantId, UserId } from '../schema/types.js';
import type { BillingStore } from './persistence.js';
import { getBillingStore, resetBillingStore as resetStore } from './persistence.js';
import { cleanForFirestore } from '../../utils/document-sanitize.js';

const log = getLogger().child({ module: 'marketplace-billing' });

// ============================================================================
// PERSISTENCE INTEGRATION
// ============================================================================

let persistenceStore: BillingStore | null = null;

/** Get the billing store (lazy initialization) */
async function getStore(): Promise<BillingStore | null> {
  if (persistenceStore) return persistenceStore;

  try {
    persistenceStore = await getBillingStore();
    return persistenceStore;
  } catch {
    // In-memory fallback if persistence fails
    return null;
  }
}

// ============================================================================
// TYPES
// ============================================================================

export interface UsageRecord {
  id: string;
  userId: UserId;
  tenantId?: TenantId;
  itemId: MarketplaceId;
  itemType: 'tool' | 'agent';
  timestamp: string;
  metrics: UsageMetrics;
}

export interface UsageMetrics {
  /** Number of executions */
  executions: number;
  /** Total execution time in milliseconds */
  executionTimeMs: number;
  /** Data transferred in bytes */
  dataTransferBytes: number;
  /** Token count (for LLM-based tools) */
  tokens?: number;
}

export interface UsageSummary {
  period: string; // e.g., "2024-01"
  userId: UserId;
  itemId: MarketplaceId;
  totals: UsageMetrics;
  quota: Quota;
  billedAmount: BilledAmount;
}

export interface Quota {
  /** Max executions per period */
  maxExecutions: number;
  /** Max execution time per period (ms) */
  maxExecutionTimeMs: number;
  /** Current usage against quota */
  currentExecutions: number;
  currentExecutionTimeMs: number;
  /** Percentage of quota used */
  usagePercentage: number;
  /** Whether quota is exceeded */
  exceeded: boolean;
  /** Reset date for quota */
  resetsAt: string;
}

export interface BilledAmount {
  /** Amount in cents */
  amountCents: number;
  /** Currency code */
  currency: string;
  /** Breakdown by pricing component */
  breakdown: Array<{
    component: string;
    quantity: number;
    unitPriceCents: number;
    totalCents: number;
  }>;
}

export interface RevenueShare {
  itemId: MarketplaceId;
  publisherId: string;
  period: string;
  grossRevenueCents: number;
  platformFeeCents: number; // 20%
  publisherShareCents: number; // 80%
  status: 'pending' | 'paid' | 'scheduled';
  payoutDate?: string;
}

// Quota limits by subscription tier
const TIER_QUOTAS: Record<string, { executions: number; timeMs: number }> = {
  free: { executions: 100, timeMs: 60_000 }, // 100 executions, 1 min total time
  friend: { executions: 1000, timeMs: 600_000 }, // 1000 executions, 10 min
  partner: { executions: -1, timeMs: -1 }, // Unlimited
};

// Platform fee percentage
const PLATFORM_FEE_PERCENT = 20;

// ============================================================================
// IN-MEMORY STORAGE (Firestore in production)
// ============================================================================

interface BillingState {
  usageRecords: UsageRecord[];
  monthlyUsage: Map<string, UsageMetrics>; // key: `${userId}:${itemId}:${period}`
  revenueShares: RevenueShare[];
}

const state: BillingState = {
  usageRecords: [],
  monthlyUsage: new Map(),
  revenueShares: [],
};

// ============================================================================
// USAGE TRACKING
// ============================================================================

/**
 * Record usage for billing
 */
export function recordUsage(record: Omit<UsageRecord, 'id'>): UsageRecord {
  const fullRecord: UsageRecord = {
    ...record,
    id: `usage_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  };

  state.usageRecords.push(fullRecord);

  // Update monthly aggregates
  const period = fullRecord.timestamp.slice(0, 7); // YYYY-MM
  const key = `${fullRecord.userId}:${fullRecord.itemId}:${period}`;

  const existing = state.monthlyUsage.get(key) || {
    executions: 0,
    executionTimeMs: 0,
    dataTransferBytes: 0,
    tokens: 0,
  };

  existing.executions += fullRecord.metrics.executions;
  existing.executionTimeMs += fullRecord.metrics.executionTimeMs;
  existing.dataTransferBytes += fullRecord.metrics.dataTransferBytes;
  if (fullRecord.metrics.tokens) {
    existing.tokens = (existing.tokens || 0) + fullRecord.metrics.tokens;
  }

  state.monthlyUsage.set(key, existing);

  // Persist to Firestore (fire-and-forget with retry)
  void persistUsageRecord(fullRecord, period, existing);

  log.debug(
    {
      userId: fullRecord.userId,
      itemId: fullRecord.itemId,
      executions: fullRecord.metrics.executions,
    },
    'Usage recorded'
  );

  return fullRecord;
}

/**
 * Persist usage record to Firestore with retry
 */
async function persistUsageRecord(
  record: UsageRecord,
  period: string,
  monthlyMetrics: UsageMetrics
): Promise<void> {
  const maxRetries = 3;
  const backoffMs = 1000;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const store = await getStore();
      if (!store) return; // No persistence available

      // Save individual usage record
      await store.saveUsageRecord(record);

      // Update monthly aggregate
      await store.updateMonthlyUsage(record.userId, record.itemId, period, monthlyMetrics);

      return; // Success
    } catch (error) {
      if (attempt === maxRetries) {
        log.error({ error, recordId: record.id }, 'Failed to persist usage record after retries');
      } else {
        log.warn({ error, attempt }, 'Retrying usage persistence');
        await new Promise<void>((resolve) => {
          setTimeout(resolve, backoffMs * attempt);
        });
      }
    }
  }
}

/**
 * Get usage summary for a user and item
 */
export function getUsageSummary(
  userId: UserId,
  itemId: MarketplaceId,
  subscriptionTier = 'free'
): UsageSummary {
  const now = new Date();
  const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const key = `${userId}:${itemId}:${period}`;

  const usage = state.monthlyUsage.get(key) || {
    executions: 0,
    executionTimeMs: 0,
    dataTransferBytes: 0,
  };

  // Get quota limits
  const tierQuota = TIER_QUOTAS[subscriptionTier] || TIER_QUOTAS.free;
  const quotaExceeded =
    (tierQuota.executions > 0 && usage.executions >= tierQuota.executions) ||
    (tierQuota.timeMs > 0 && usage.executionTimeMs >= tierQuota.timeMs);

  const usagePercentage =
    tierQuota.executions > 0 ? Math.round((usage.executions / tierQuota.executions) * 100) : 0;

  // Calculate next reset (first of next month)
  const resetDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  return {
    period,
    userId,
    itemId,
    totals: usage,
    quota: {
      maxExecutions: tierQuota.executions,
      maxExecutionTimeMs: tierQuota.timeMs,
      currentExecutions: usage.executions,
      currentExecutionTimeMs: usage.executionTimeMs,
      usagePercentage,
      exceeded: quotaExceeded,
      resetsAt: resetDate.toISOString(),
    },
    billedAmount: {
      amountCents: 0, // Free tier
      currency: 'USD',
      breakdown: [],
    },
  };
}

/**
 * Check if user can execute (quota check)
 *
 * NOTE: For thread-safe quota enforcement, use checkAndIncrementQuota instead.
 * This function only checks the current state without incrementing.
 */
export function checkQuota(
  userId: UserId,
  itemId: MarketplaceId,
  subscriptionTier = 'free'
): { allowed: boolean; reason?: string; upgradeRequired?: boolean } {
  const summary = getUsageSummary(userId, itemId, subscriptionTier);

  if (summary.quota.exceeded) {
    return {
      allowed: false,
      reason: `Monthly quota exceeded (${summary.quota.currentExecutions}/${summary.quota.maxExecutions} executions)`,
      upgradeRequired: subscriptionTier === 'free',
    };
  }

  return { allowed: true };
}

/**
 * Atomically check and increment quota.
 *
 * Uses Firestore transactions to prevent race conditions where multiple
 * concurrent requests could exceed the quota.
 *
 * @returns Whether the execution is allowed AND increments the counter atomically
 */
export async function checkAndIncrementQuota(
  userId: UserId,
  itemId: MarketplaceId,
  subscriptionTier = 'free'
): Promise<{ allowed: boolean; reason?: string; upgradeRequired?: boolean; newCount?: number }> {
  const tierQuota = TIER_QUOTAS[subscriptionTier] || TIER_QUOTAS.free;

  // Unlimited tier
  if (tierQuota.executions < 0) {
    return { allowed: true };
  }

  const now = new Date();
  const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const key = `${userId}:${itemId}:${period}`;

  try {
    const store = await getStore();
    if (!store) {
      // Fallback to non-atomic check if no persistence
      log.warn('No persistence store, falling back to non-atomic quota check');
      return checkQuota(userId, itemId, subscriptionTier);
    }

    // Use Firestore transaction for atomic check-and-increment
    const { getAdminFirestore } = await import('../../utils/firebase-admin-app.js');
    const db = getAdminFirestore();
    const docRef = db.collection('marketplace_monthly_usage').doc(key);

    const result = await db.runTransaction(async (transaction) => {
      const doc = await transaction.get(docRef);

      let currentExecutions = 0;
      if (doc.exists) {
        const data = doc.data();
        currentExecutions = data?.metrics?.executions || 0;
      }

      // Check if already at or over quota
      if (currentExecutions >= tierQuota.executions) {
        return {
          allowed: false,
          reason: `Monthly quota exceeded (${currentExecutions}/${tierQuota.executions} executions)`,
          upgradeRequired: subscriptionTier === 'free',
          newCount: currentExecutions,
        };
      }

      // Increment counter atomically
      const newCount = currentExecutions + 1;

      if (doc.exists) {
        transaction.update(docRef, {
          'metrics.executions': newCount,
          _updatedAt: new Date(),
        });
      } else {
        transaction.set(docRef, {
          userId,
          itemId,
          period,
          metrics: {
            executions: newCount,
            executionTimeMs: 0,
            dataTransferBytes: 0,
          },
          _createdAt: new Date(),
          _updatedAt: new Date(),
        });
      }

      return { allowed: true, newCount };
    });

    // Also update in-memory cache for consistency
    const existing = state.monthlyUsage.get(key) || {
      executions: 0,
      executionTimeMs: 0,
      dataTransferBytes: 0,
    };
    existing.executions = result.newCount || existing.executions;
    state.monthlyUsage.set(key, existing);

    return result;
  } catch (error) {
    log.error(
      { error: String(error), userId, itemId },
      'Atomic quota check failed, using non-atomic fallback'
    );
    // Fallback to non-atomic check
    return checkQuota(userId, itemId, subscriptionTier);
  }
}

// ============================================================================
// BILLING CALCULATION
// ============================================================================

/**
 * Calculate billing for a tool based on pricing model
 */
export function calculateBilling(usage: UsageMetrics, pricing: Pricing): BilledAmount {
  const breakdown: BilledAmount['breakdown'] = [];
  let totalCents = 0;

  switch (pricing.model) {
    case 'free':
      // No charge
      break;

    case 'one-time':
      // One-time purchase, no per-use charge
      break;

    case 'usage-based':
      // Per-execution pricing
      if (pricing.priceInCents && usage.executions > 0) {
        const executionCost = pricing.priceInCents * usage.executions;
        breakdown.push({
          component: 'executions',
          quantity: usage.executions,
          unitPriceCents: pricing.priceInCents,
          totalCents: executionCost,
        });
        totalCents += executionCost;
      }
      break;

    case 'subscription':
      // Subscription handled separately
      break;

    case 'custom':
      // Custom pricing logic
      break;
  }

  return {
    amountCents: totalCents,
    currency: 'USD',
    breakdown,
  };
}

// ============================================================================
// REVENUE SHARE
// ============================================================================

/**
 * Calculate revenue share for a publisher
 */
export function calculateRevenueShare(
  itemId: MarketplaceId,
  publisherId: string,
  period: string,
  grossRevenueCents: number
): RevenueShare {
  const platformFeeCents = Math.round(grossRevenueCents * (PLATFORM_FEE_PERCENT / 100));
  const publisherShareCents = grossRevenueCents - platformFeeCents;

  // Schedule payout for 15th of next month
  const [year, month] = period.split('-').map(Number);
  const payoutDate = new Date(year, month, 15); // Month is 0-indexed, so this is next month

  const share: RevenueShare = {
    itemId,
    publisherId,
    period,
    grossRevenueCents,
    platformFeeCents,
    publisherShareCents,
    status: 'scheduled',
    payoutDate: payoutDate.toISOString(),
  };

  state.revenueShares.push(share);

  // Persist to Firestore (fire-and-forget with retry)
  void persistRevenueShare(share);

  log.info(
    { itemId, publisherId, period, grossRevenueCents, publisherShareCents },
    'Revenue share calculated'
  );

  return share;
}

/**
 * Persist revenue share to Firestore with retry
 */
async function persistRevenueShare(share: RevenueShare): Promise<void> {
  const maxRetries = 3;
  const backoffMs = 1000;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const store = await getStore();
      if (!store) return; // No persistence available

      await store.saveRevenueShare(share);
      return; // Success
    } catch (error) {
      if (attempt === maxRetries) {
        log.error(
          { error, itemId: share.itemId, period: share.period },
          'Failed to persist revenue share after retries'
        );
      } else {
        log.warn({ error, attempt }, 'Retrying revenue share persistence');
        await new Promise<void>((resolve) => {
          setTimeout(resolve, backoffMs * attempt);
        });
      }
    }
  }
}

/**
 * Get pending payouts for a publisher
 */
export function getPendingPayouts(publisherId: string): RevenueShare[] {
  return state.revenueShares.filter((s) => s.publisherId === publisherId && s.status !== 'paid');
}

/**
 * Mark payout as completed
 */
export function markPayoutComplete(shareId: string): void {
  const share = state.revenueShares.find((s) => `${s.itemId}:${s.period}` === shareId);
  if (share) {
    share.status = 'paid';
    log.info({ shareId }, 'Payout marked complete');
  }
}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Get usage history for reporting
 */
export function getUsageHistory(
  userId: UserId,
  options?: {
    itemId?: MarketplaceId;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }
): UsageRecord[] {
  let records = state.usageRecords.filter((r) => r.userId === userId);

  if (options?.itemId) {
    records = records.filter((r) => r.itemId === options.itemId);
  }

  if (options?.startDate) {
    records = records.filter((r) => r.timestamp >= options.startDate!);
  }

  if (options?.endDate) {
    records = records.filter((r) => r.timestamp <= options.endDate!);
  }

  // Sort by timestamp descending
  records.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  if (options?.limit) {
    records = records.slice(0, options.limit);
  }

  return records;
}

/**
 * Clear billing data (for testing)
 */
export function clearBillingData(): void {
  state.usageRecords = [];
  state.monthlyUsage.clear();
  state.revenueShares = [];
  persistenceStore = null;
  resetStore();
}

// ============================================================================
// INITIALIZATION
// ============================================================================

/**
 * Initialize billing system
 */
export async function initializeBilling(): Promise<void> {
  // Initialize persistence store
  try {
    persistenceStore = await getBillingStore();
    log.info(
      { storeAvailable: persistenceStore.isAvailable() },
      'Billing system initialized with persistence'
    );
  } catch (error) {
    log.warn({ error }, 'Billing system initialized without persistence');
  }
}

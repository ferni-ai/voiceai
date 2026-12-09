/**
 * Plaid Live `bankData` Aggregate Totals Source-Record Port (W8).
 *
 * Hard privacy invariant (§4.2 & W8):
 * - **ZERO raw bank transaction documents** are ever written to `bogle_users/{uid}/facts`
 *   or persisted anywhere by this port (`storedTransactionDocs: 0`, `persistedToFacts: 0`).
 * - Queries live per call only for a server-verified member (`verifiedCaller: true`).
 * - Any payload carrying raw transaction arrays is structurally rejected.
 *
 * Strictly gated by `ONTOLOGY_MAPPERS` (off -> zero reads, zero writes).
 * Pure port module: zero Firestore imports.
 *
 * @module memory/ontology/ports/finance
 */

import type { Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { isValidMemberUserId } from '../use-cases/entity-redirect.js';
import { ontologyMappersEnabled } from '../mapping/shared.js';

const log = createLogger({ module: 'ontology-port-finance' });

const FORBIDDEN_RAW_TX_KEYS = new Set([
  'transactions',
  'rawTransactions',
  'plaidTransactions',
  'bankTransactions',
  'transactionDocs',
]);

export interface CategoryAggregateTotal {
  readonly category: string;
  readonly totalAmount: number;
  readonly currency: string;
  readonly transactionCount: number;
}

export interface LiveFinanceAggregatePayload {
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly accountCount: number;
  readonly categoryTotals: readonly CategoryAggregateTotal[];
  readonly totalOutflow: number;
  readonly totalInflow: number;
  readonly currency: string;
}

export type PlaidPortOutcome =
  | { readonly outcome: 'data'; readonly data: LiveFinanceAggregatePayload }
  | { readonly outcome: 'not_connected' | 'needs_reauth' | 'unreachable' };

/** Live per-call `bankData` port (never stores transactions). */
export interface PlaidLiveTotalsPort {
  readonly fetchLiveTotals: (
    userId: string,
    window: { readonly startDate: string; readonly endDate: string }
  ) => Promise<PlaidPortOutcome>;
}

export interface FinanceTotalsSummary {
  readonly externalUri: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly accountCount: number;
  readonly categoryTotals: readonly CategoryAggregateTotal[];
  readonly totalOutflow: number;
  readonly totalInflow: number;
  readonly currency: string;
  readonly ephemeral: true;
}

export interface ReadLiveFinanceOptions {
  readonly startDate: string;
  readonly endDate: string;
  readonly verifiedCaller: boolean;
  readonly minorHeld?: boolean;
}

export type ReadLiveFinanceResult =
  | {
      readonly ok: true;
      readonly outcome: 'data';
      readonly summary: FinanceTotalsSummary;
      readonly persistedToFacts: 0;
      readonly storedTransactionDocs: 0;
    }
  | {
      readonly ok: false;
      readonly reason:
        | 'disabled'
        | 'not_connected'
        | 'needs_verification'
        | 'needs_reauth'
        | 'unreachable'
        | 'minor_held'
        | 'raw_transactions_forbidden';
      readonly summary: null;
      readonly persistedToFacts: 0;
      readonly storedTransactionDocs: 0;
    };

function containsRawTransactionDocs(payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) return false;
  const obj = payload as Record<string, unknown>;
  return Object.keys(obj).some((k) => FORBIDDEN_RAW_TX_KEYS.has(k));
}

function sanitizeCategoryTotals(
  raw: readonly CategoryAggregateTotal[]
): CategoryAggregateTotal[] {
  const out: CategoryAggregateTotal[] = [];
  for (const item of raw) {
    if (
      typeof item.category !== 'string' ||
      !item.category.trim() ||
      !Number.isFinite(item.totalAmount) ||
      !Number.isSafeInteger(item.transactionCount) ||
      item.transactionCount < 0
    ) {
      continue;
    }
    out.push({
      category: item.category.trim().toLowerCase().slice(0, 60),
      totalAmount: Math.round(item.totalAmount * 100) / 100,
      currency: (item.currency || 'USD').toUpperCase().slice(0, 8),
      transactionCount: item.transactionCount,
    });
  }
  return out;
}

/**
 * Reads live Plaid aggregate totals for a verified member (`peter-john` scope).
 * Enforces **0 raw bank transaction docs** written to `facts` or persisted anywhere.
 */
export async function readLiveFinanceTotals(
  port: PlaidLiveTotalsPort,
  userId: string,
  opts: ReadLiveFinanceOptions,
  env: Env = process.env
): Promise<ReadLiveFinanceResult> {
  if (!ontologyMappersEnabled(env)) {
    return {
      ok: false,
      reason: 'disabled',
      summary: null,
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    };
  }
  if (!isValidMemberUserId(userId)) {
    return {
      ok: false,
      reason: 'not_connected',
      summary: null,
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    };
  }
  if (opts.minorHeld) {
    return {
      ok: false,
      reason: 'minor_held',
      summary: null,
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    };
  }
  if (!opts.verifiedCaller) {
    return {
      ok: false,
      reason: 'needs_verification',
      summary: null,
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    };
  }

  const result = await port.fetchLiveTotals(userId, {
    startDate: opts.startDate,
    endDate: opts.endDate,
  });
  if (result.outcome !== 'data') {
    log.debug({ uid: userId, outcome: result.outcome }, 'Plaid live totals unavailable');
    return {
      ok: false,
      reason: result.outcome,
      summary: null,
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    };
  }

  if (containsRawTransactionDocs(result.data)) {
    log.warn(
      { uid: userId, reason: 'raw_transactions_forbidden' },
      'Refused raw bank transactions from live finance port'
    );
    return {
      ok: false,
      reason: 'raw_transactions_forbidden',
      summary: null,
      persistedToFacts: 0,
      storedTransactionDocs: 0,
    };
  }

  const categoryTotals = sanitizeCategoryTotals(result.data.categoryTotals);
  log.debug(
    { uid: userId, outcome: 'data', categoryCount: categoryTotals.length },
    'Projected ephemeral live finance totals'
  );

  return {
    ok: true,
    outcome: 'data',
    summary: {
      externalUri: `uri:plaid:totals:${opts.startDate}:${opts.endDate}`,
      periodStart: result.data.periodStart,
      periodEnd: result.data.periodEnd,
      accountCount: Math.max(0, Math.floor(result.data.accountCount)),
      categoryTotals,
      totalOutflow: Math.round(result.data.totalOutflow * 100) / 100,
      totalInflow: Math.round(result.data.totalInflow * 100) / 100,
      currency: (result.data.currency || 'USD').toUpperCase().slice(0, 8),
      ephemeral: true,
    },
    persistedToFacts: 0,
    storedTransactionDocs: 0,
  };
}

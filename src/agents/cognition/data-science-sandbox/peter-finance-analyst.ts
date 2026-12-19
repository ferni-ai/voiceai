/**
 * Peter Finance Analyst — Nature PHA Ephemeral Plaid Cash-Flow Sub-Agent
 *
 * Computes deterministic cash-flow projections, burn-rate math, and runway
 * calculations inside the isolated PHA sandbox using anonymized numeric series.
 *
 * STRICT W8 PRIVACY INVARIANT:
 * - Zero persisted Plaid transaction rows (0 writes to facts or Firestore).
 * - Strips merchant names, descriptions, account masks, and IDs before sandbox.
 * - Zero transaction PII or raw caller identifiers in structured logs.
 *
 * @module agents/cognition/data-science-sandbox/peter-finance-analyst
 */

import { createHash } from 'node:crypto';

import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  runSandboxedAnalysis,
  verifyNumericProvenance,
  type ProvenanceReceipt,
} from './sandbox-runner.js';

const log = createLogger({ module: 'peter-finance-analyst' });

const MAX_RUNWAY_DAYS = 9_999;

const PETER_FINANCE_SCRIPT = `
import statistics

liquid_balance = float(DATA["liquidBalanceUsd"])
window_days = max(1, int(DATA["windowDays"]))
monthly_income_override = DATA["monthlyIncomeUsd"]
daily_outflows = [float(x) for x in DATA["dailyOutflows"]]
daily_inflows = [float(x) for x in DATA["dailyInflows"]]

total_outflow = sum(daily_outflows)
total_inflow = sum(daily_inflows)
if monthly_income_override is not None:
    expected_inflow_window = float(monthly_income_override) * (window_days / 30.0)
    effective_inflow = max(total_inflow, expected_inflow_window)
else:
    effective_inflow = total_inflow

net_cash_flow = effective_inflow - total_outflow
daily_burn = total_outflow / window_days
monthly_burn = daily_burn * 30.0
daily_inflow_rate = effective_inflow / window_days
monthly_inflow = daily_inflow_rate * 30.0
daily_net_burn = max(0.0, daily_burn - daily_inflow_rate)
net_monthly_burn = daily_net_burn * 30.0

if daily_net_burn > 0.0:
    runway_days = min(9999.0, max(0.0, liquid_balance / daily_net_burn))
else:
    runway_days = 9999.0
runway_months = runway_days / 30.0

daily_net_delta = daily_inflow_rate - daily_burn
proj_30 = liquid_balance + daily_net_delta * 30.0
proj_60 = liquid_balance + daily_net_delta * 60.0
proj_90 = liquid_balance + daily_net_delta * 90.0

m = len(daily_outflows)
if m >= 2:
    xm = (m - 1) / 2.0
    ym = statistics.fmean(daily_outflows)
    num = sum((i - xm) * (daily_outflows[i] - ym) for i in range(m))
    den = sum((i - xm) ** 2 for i in range(m))
    burn_slope = num / den if den > 0 else 0.0
else:
    burn_slope = 0.0

savings_rate = ((monthly_inflow - monthly_burn) / monthly_inflow) * 100.0 if monthly_inflow > 0 else -100.0

RESULT = {
    "windowDays": float(window_days),
    "totalInflowUsd": effective_inflow,
    "totalOutflowUsd": total_outflow,
    "netCashFlowUsd": net_cash_flow,
    "dailyBurnRateUsd": daily_burn,
    "monthlyBurnRateUsd": monthly_burn,
    "monthlyInflowUsd": monthly_inflow,
    "netMonthlyBurnUsd": net_monthly_burn,
    "runwayDays": runway_days,
    "runwayMonths": runway_months,
    "projectedBalance30dUsd": proj_30,
    "projectedBalance60dUsd": proj_60,
    "projectedBalance90dUsd": proj_90,
    "burnTrendSlopePerDay": burn_slope,
    "savingsRatePct": savings_rate,
}
`.trim();

export const PETER_FINANCE_SCRIPT_SHA256 = createHash('sha256')
  .update(PETER_FINANCE_SCRIPT)
  .digest('hex');

interface EphemeralPlaidTransaction {
  readonly date: string;
  /** Plaid convention: positive = outflow/spend, negative = inflow/deposit. */
  readonly amountUsd: number;
  readonly pending?: boolean;
  /** Stripped prior to sandbox and never logged or persisted. */
  readonly merchantName?: string;
  readonly category?: string;
}

export interface EphemeralPlaidSnapshot {
  readonly liquidBalanceUsd: number;
  readonly windowDays: number;
  readonly monthlyIncomeUsd?: number;
  readonly transactions: readonly EphemeralPlaidTransaction[];
}

interface PeterFinanceMetrics {
  readonly windowDays: number;
  readonly totalInflowUsd: number;
  readonly totalOutflowUsd: number;
  readonly netCashFlowUsd: number;
  readonly dailyBurnRateUsd: number;
  readonly monthlyBurnRateUsd: number;
  readonly monthlyInflowUsd: number;
  readonly netMonthlyBurnUsd: number;
  readonly runwayDays: number;
  readonly runwayMonths: number;
  readonly projectedBalance30dUsd: number;
  readonly projectedBalance60dUsd: number;
  readonly projectedBalance90dUsd: number;
  readonly burnTrendSlopePerDay: number;
  readonly savingsRatePct: number;
}

export interface PeterFinanceAnalysis {
  readonly metrics: PeterFinanceMetrics;
  readonly runwayRiskTier: 'surplus' | 'comfortable' | 'watch' | 'urgent';
  readonly provenance: ProvenanceReceipt;
}

/**
 * Strip all transaction identifiers/merchant PII and fold transactions into
 * anonymous positional daily outflow/inflow vectors for the sandbox.
 */
function anonymizeToDailyVectors(
  transactions: readonly EphemeralPlaidTransaction[],
  windowDays: number
): { readonly dailyOutflows: number[]; readonly dailyInflows: number[] } {
  const days = Math.max(1, Math.min(90, Math.round(windowDays)));
  const dailyOutflows = new Array<number>(days).fill(0);
  const dailyInflows = new Array<number>(days).fill(0);

  const validDates = transactions
    .filter((t) => !t.pending && Number.isFinite(t.amountUsd))
    .map((t) => Date.parse(t.date))
    .filter((ms) => Number.isFinite(ms));
  if (validDates.length === 0) return { dailyOutflows, dailyInflows };

  const maxDayMs = Math.max(...validDates);
  const startDayMs = maxDayMs - (days - 1) * 86_400_000;

  for (const tx of transactions) {
    if (tx.pending || !Number.isFinite(tx.amountUsd)) continue;
    const ms = Date.parse(tx.date);
    if (!Number.isFinite(ms)) continue;
    const idx = Math.floor((ms - startDayMs) / 86_400_000);
    if (idx < 0 || idx >= days) continue;
    if (tx.amountUsd > 0) dailyOutflows[idx] = (dailyOutflows[idx] ?? 0) + tx.amountUsd;
    else if (tx.amountUsd < 0)
      dailyInflows[idx] = (dailyInflows[idx] ?? 0) + Math.abs(tx.amountUsd);
  }
  return { dailyOutflows, dailyInflows };
}

function toMetrics(raw: Readonly<Record<string, number>>): PeterFinanceMetrics {
  return {
    windowDays: raw.windowDays ?? 0,
    totalInflowUsd: raw.totalInflowUsd ?? 0,
    totalOutflowUsd: raw.totalOutflowUsd ?? 0,
    netCashFlowUsd: raw.netCashFlowUsd ?? 0,
    dailyBurnRateUsd: raw.dailyBurnRateUsd ?? 0,
    monthlyBurnRateUsd: raw.monthlyBurnRateUsd ?? 0,
    monthlyInflowUsd: raw.monthlyInflowUsd ?? 0,
    netMonthlyBurnUsd: raw.netMonthlyBurnUsd ?? 0,
    runwayDays: raw.runwayDays ?? MAX_RUNWAY_DAYS,
    runwayMonths: raw.runwayMonths ?? MAX_RUNWAY_DAYS / 30,
    projectedBalance30dUsd: raw.projectedBalance30dUsd ?? 0,
    projectedBalance60dUsd: raw.projectedBalance60dUsd ?? 0,
    projectedBalance90dUsd: raw.projectedBalance90dUsd ?? 0,
    burnTrendSlopePerDay: raw.burnTrendSlopePerDay ?? 0,
    savingsRatePct: raw.savingsRatePct ?? 0,
  };
}

/**
 * Run Peter's ephemeral sandboxed cash-flow and runway analysis.
 * Strictly zero persistence and zero transaction PII in logs.
 */
export async function runPeterFinanceAnalysis(
  snapshot: EphemeralPlaidSnapshot,
  options?: { readonly enabled?: boolean; readonly env?: Env }
): Promise<PeterFinanceAnalysis | null> {
  const isEnabled = options?.enabled ?? flagOn('PHA_DATA_SCIENCE_SANDBOX', options?.env);
  if (!isEnabled) return null;
  if (!Number.isFinite(snapshot.liquidBalanceUsd) || snapshot.windowDays < 1) return null;

  const days = Math.max(1, Math.min(90, Math.round(snapshot.windowDays)));
  const { dailyOutflows, dailyInflows } = anonymizeToDailyVectors(snapshot.transactions, days);

  const result = await runSandboxedAnalysis({
    code: PETER_FINANCE_SCRIPT,
    schemaId: 'peter-cashflow-ephemeral-v1',
    data: {
      liquidBalanceUsd: snapshot.liquidBalanceUsd,
      windowDays: days,
      monthlyIncomeUsd:
        snapshot.monthlyIncomeUsd !== undefined && Number.isFinite(snapshot.monthlyIncomeUsd)
          ? snapshot.monthlyIncomeUsd
          : null,
      dailyOutflows,
      dailyInflows,
    },
    enabled: true,
    env: options?.env,
  });
  if (!result.ok) return null;

  const verification = verifyNumericProvenance(result.receipt, PETER_FINANCE_SCRIPT_SHA256);
  if (!verification.valid) {
    log.warn({ reason: verification.reason }, 'Rejected Peter finance provenance receipt');
    return null;
  }

  const metrics = toMetrics(verification.verifiedNumericOutput);
  const runwayRiskTier =
    metrics.netMonthlyBurnUsd <= 0
      ? 'surplus'
      : metrics.runwayMonths >= 6
        ? 'comfortable'
        : metrics.runwayMonths >= 3
          ? 'watch'
          : 'urgent';

  log.info(
    {
      transactionCount: snapshot.transactions.length,
      windowDays: days,
      codeSha256Prefix: result.receipt.codeSha256.slice(0, 12),
      runwayRiskTier,
    },
    'Completed ephemeral Peter cash-flow analysis'
  );
  return { metrics, runwayRiskTier, provenance: result.receipt };
}

/** Format verified Peter cash-flow analysis into a grounded, zero-PII voice summary. */
export function formatPeterFinanceSummary(analysis: PeterFinanceAnalysis): string {
  const { metrics, runwayRiskTier } = analysis;
  if (runwayRiskTier === 'surplus') {
    return (
      `Cash-flow positive over ${metrics.windowDays} days: monthly burn $${metrics.monthlyBurnRateUsd.toFixed(0)}, ` +
      `projected 90-day balance $${metrics.projectedBalance90dUsd.toFixed(0)} (savings rate ${metrics.savingsRatePct.toFixed(1)}%).`
    );
  }
  return (
    `Over ${metrics.windowDays} days, gross monthly burn is $${metrics.monthlyBurnRateUsd.toFixed(0)} ` +
    `(net burn $${metrics.netMonthlyBurnUsd.toFixed(0)}/mo), runway is ${metrics.runwayMonths.toFixed(1)} months ` +
    `(${Math.round(metrics.runwayDays)} days), 90-day projected balance $${metrics.projectedBalance90dUsd.toFixed(0)}.`
  );
}

/**
 * Pure cash-flow forecasting and spending anomaly detection engines.
 *
 * @module services/finance/prediction/cash-flow-and-anomalies
 */

import { advanceDateByFrequency } from './recurring-detection.js';
import type {
  Bill,
  CashFlowForecast,
  CashFlowWarning,
  CategorySpendingBreakdown,
  IncomeSource,
  SpendingAnomaly,
  TransactionRecord,
} from './types.js';

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDate(date: Date): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${days[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}`;
}

function projectInflows(
  income: IncomeSource[],
  today: Date,
  endDate: Date
): CashFlowForecast['inflows'] {
  const inflows: CashFlowForecast['inflows'] = [];
  for (const inc of income) {
    let nextDate = new Date(inc.nextExpected);
    while (nextDate <= endDate) {
      if (nextDate >= today) {
        inflows.push({ date: new Date(nextDate), amount: inc.amount, source: inc.name });
      }
      nextDate = advanceDateByFrequency(nextDate, inc.frequency);
    }
  }
  return inflows;
}

function projectOutflows(bills: Bill[], today: Date, endDate: Date): CashFlowForecast['outflows'] {
  const outflows: CashFlowForecast['outflows'] = [];
  for (const bill of bills) {
    let nextDate = new Date(bill.dueDate);
    while (nextDate <= endDate) {
      if (nextDate >= today) {
        outflows.push({ date: new Date(nextDate), amount: bill.amount, description: bill.name });
      }
      nextDate = advanceDateByFrequency(nextDate, bill.frequency);
    }
  }
  return outflows;
}

function buildCashFlowWarnings(
  currentBalance: number,
  projectedLow: { date: Date; balance: number },
  outflows: CashFlowForecast['outflows']
): CashFlowWarning[] {
  const warnings: CashFlowWarning[] = [];

  if (projectedLow.balance < 0) {
    warnings.push({
      type: 'overdraft_risk',
      severity: 'alert',
      message: `Balance could go negative (~$${Math.abs(projectedLow.balance).toFixed(0)}) around ${formatDate(projectedLow.date)}`,
      date: projectedLow.date,
      amount: projectedLow.balance,
    });
  } else if (projectedLow.balance < 100) {
    warnings.push({
      type: 'low_balance',
      severity: 'warning',
      message: `Balance could drop to $${projectedLow.balance.toFixed(0)} around ${formatDate(projectedLow.date)}`,
      date: projectedLow.date,
      amount: projectedLow.balance,
    });
  }

  for (const bill of outflows) {
    if (bill.amount > currentBalance * 0.3) {
      warnings.push({
        type: 'large_bill',
        severity: 'info',
        message: `${bill.description} ($${bill.amount.toFixed(0)}) due ${formatDate(bill.date)}`,
        date: bill.date,
        amount: bill.amount,
      });
    }
  }

  return warnings;
}

export function computeCashFlowForecast(params: {
  currentBalance: number;
  daysOut: number;
  income: IncomeSource[];
  bills: Bill[];
  today?: Date;
}): CashFlowForecast {
  const { currentBalance, daysOut, income, bills } = params;
  const today = params.today ? new Date(params.today) : new Date();
  const endDate = new Date(today);
  endDate.setDate(today.getDate() + daysOut);

  const inflows = projectInflows(income, today, endDate);
  const outflows = projectOutflows(bills, today, endDate);

  const dailyBalances: Array<{ date: Date; balance: number }> = [];
  let runningBalance = currentBalance;
  let projectedLow = { date: today, balance: currentBalance };

  for (let d = 0; d <= daysOut; d++) {
    const checkDate = new Date(today);
    checkDate.setDate(today.getDate() + d);

    for (const inflow of inflows) {
      if (isSameDay(inflow.date, checkDate)) runningBalance += inflow.amount;
    }
    for (const outflow of outflows) {
      if (isSameDay(outflow.date, checkDate)) runningBalance -= outflow.amount;
    }

    dailyBalances.push({ date: new Date(checkDate), balance: runningBalance });
    if (runningBalance < projectedLow.balance) {
      projectedLow = { date: new Date(checkDate), balance: runningBalance };
    }
  }

  const warnings = buildCashFlowWarnings(currentBalance, projectedLow, outflows);
  const projectedBalance =
    dailyBalances.length > 0 ? dailyBalances[dailyBalances.length - 1].balance : currentBalance;

  return {
    currentBalance,
    projectedBalance,
    daysOut,
    inflows,
    outflows,
    warnings,
    projectedLow,
  };
}

export function analyzeSpendingAnomalies(
  recentTxns: TransactionRecord[],
  recentAnalysis: CategorySpendingBreakdown,
  historicalAnalysis: CategorySpendingBreakdown,
  now = new Date()
): SpendingAnomaly[] {
  const anomalies: SpendingAnomaly[] = [];

  for (const [category, recent] of Object.entries(recentAnalysis.byCategory)) {
    const hasHistorical = category in historicalAnalysis.byCategory;
    if (!hasHistorical) {
      if (recent.total > 100) {
        anomalies.push({
          type: 'category_increase',
          description: `New spending category: ${category}`,
          amount: recent.total,
          percentAboveNormal: 100,
          category,
          date: now,
        });
      }
      continue;
    }

    const historical = historicalAnalysis.byCategory[category];
    const increase = ((recent.total - historical.total) / historical.total) * 100;
    if (increase > 50 && recent.total - historical.total > 100) {
      anomalies.push({
        type: 'category_increase',
        description: `${category} spending up ${Math.round(increase)}% from last month`,
        amount: recent.total,
        percentAboveNormal: increase,
        category,
        date: now,
      });
    }
  }

  const positiveCount = recentTxns.filter((t) => t.amount > 0).length || 1;
  const avgTxnSize = recentAnalysis.totalSpending / positiveCount;

  for (const txn of recentTxns) {
    if (txn.amount > avgTxnSize * 5 && txn.amount > 200) {
      const merchant = txn.merchant_name ?? txn.name;
      anomalies.push({
        type: 'spike',
        description: `Large purchase: ${merchant}`,
        amount: txn.amount,
        percentAboveNormal: ((txn.amount - avgTxnSize) / avgTxnSize) * 100,
        merchant,
        date: new Date(txn.date),
      });
    }
  }

  return anomalies;
}

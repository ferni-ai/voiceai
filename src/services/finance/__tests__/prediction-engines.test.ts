/**
 * Unit tests for decomposed pure finance prediction engines.
 */

import { describe, it, expect } from 'vitest';
import {
  analyzeBillsFromTransactions,
  analyzeIncomeFromTransactions,
  analyzeSubscriptionCreepFromTransactions,
} from '../prediction/recurring-detection.js';
import {
  analyzeSpendingAnomalies,
  computeCashFlowForecast,
} from '../prediction/cash-flow-and-anomalies.js';
import { calculateGoalProgress, selectFinancialInsight } from '../prediction/goals-and-insights.js';

describe('finance prediction decomposed engines', () => {
  it('detects recurring monthly bills and biweekly income from transactions', () => {
    const bills = analyzeBillsFromTransactions([
      { amount: 120, date: '2026-01-05', name: 'Electric Co', category: ['Utilities'] },
      { amount: 124, date: '2026-02-04', name: 'Electric Co', category: ['Utilities'] },
      { amount: 122, date: '2026-03-06', name: 'Electric Co', category: ['Utilities'] },
    ]);
    expect(bills).toHaveLength(1);
    expect(bills[0].frequency).toBe('monthly');
    expect(bills[0].amount).toBe(122);

    const income = analyzeIncomeFromTransactions([
      { amount: -2500, date: '2026-01-01', name: 'Acme Payroll' },
      { amount: -2500, date: '2026-01-15', name: 'Acme Payroll' },
      { amount: -2500, date: '2026-01-29', name: 'Acme Payroll' },
    ]);
    expect(income).toHaveLength(1);
    expect(income[0].frequency).toBe('biweekly');
    expect(income[0].amount).toBe(2500);
  });

  it('forecasts cash flow overdraft risk and large bill warnings', () => {
    const today = new Date('2026-03-01T12:00:00Z');
    const forecast = computeCashFlowForecast({
      currentBalance: 400,
      daysOut: 10,
      today,
      income: [],
      bills: [
        {
          name: 'rent',
          amount: 1200,
          dueDate: new Date('2026-03-05T12:00:00Z'),
          frequency: 'monthly',
          category: 'Housing',
          isRecurring: true,
          confidence: 0.95,
        },
      ],
    });

    expect(forecast.projectedLow.balance).toBe(-800);
    expect(forecast.warnings.some((w) => w.type === 'overdraft_risk')).toBe(true);
    expect(forecast.warnings.some((w) => w.type === 'large_bill')).toBe(true);
  });

  it('flags category increases and 5x purchase spikes as anomalies', () => {
    const recentTxns = [
      { amount: 20, date: '2026-03-01', name: 'Cafe' },
      { amount: 20, date: '2026-03-02', name: 'Bakery' },
      { amount: 20, date: '2026-03-04', name: 'Market' },
      { amount: 20, date: '2026-03-06', name: 'Diner' },
      { amount: 20, date: '2026-03-07', name: 'Bistro' },
      { amount: 20, date: '2026-03-08', name: 'Deli' },
      { amount: 900, date: '2026-03-10', name: 'Luxury Watch' },
    ];
    const anomalies = analyzeSpendingAnomalies(
      recentTxns,
      { totalSpending: 1020, byCategory: { Dining: { total: 400, count: 6 } } },
      { totalSpending: 200, byCategory: { Dining: { total: 150, count: 3 } } }
    );

    expect(anomalies.some((a) => a.type === 'category_increase')).toBe(true);
    expect(anomalies.some((a) => a.type === 'spike' && a.merchant === 'Luxury Watch')).toBe(true);
  });

  it('identifies streaming subscription creep and potential savings', () => {
    const now = new Date('2026-04-15T12:00:00Z');
    const txns = ['Netflix', 'Hulu', 'Spotify', 'Disney'].flatMap((name) => [
      { amount: 15, date: '2026-03-01', name },
      { amount: 15, date: '2026-03-31', name },
    ]);

    const creep = analyzeSubscriptionCreepFromTransactions(txns, now);
    expect(creep.subscriptions).toHaveLength(4);
    expect(creep.potentialSavings).toBe(30);
    expect(creep.unusedSuggestions).toHaveLength(1);
  });

  it('computes goal progress and selects top cash-flow financial insight', () => {
    const nowMs = Date.UTC(2026, 0, 1);
    const progress = calculateGoalProgress(
      {
        id: 'g1',
        name: 'Emergency Fund',
        targetAmount: 1000,
        currentAmount: 1000,
        targetDate: new Date(nowMs + 60 * 24 * 60 * 60 * 1000),
        monthlyContribution: 200,
      },
      nowMs
    );
    expect(progress.percentComplete).toBe(100);
    expect(progress.onTrack).toBe(true);

    const insight = selectFinancialInsight({
      currentBalance: 100,
      projectedBalance: -50,
      daysOut: 7,
      inflows: [],
      outflows: [],
      projectedLow: { date: new Date(nowMs), balance: -50 },
      warnings: [
        {
          type: 'overdraft_risk',
          severity: 'alert',
          message: 'Balance could go negative',
          date: new Date(nowMs),
        },
      ],
    });
    expect(insight?.type).toBe('cash_flow');
    expect(insight?.severity).toBe('alert');
  });
});

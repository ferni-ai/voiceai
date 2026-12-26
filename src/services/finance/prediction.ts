/**
 * Financial Prediction Service
 *
 * Builds on Plaid integration to provide "Better than Human" financial foresight:
 * cash flow forecasting, spending anomaly detection, subscription creep analysis,
 * savings goal projections, and proactive money-stress awareness.
 *
 * @module services/finance/prediction
 */

import { createLogger } from '../../utils/safe-logger.js';
import {
  getStoredAccessToken,
  getAccountBalances,
  getTransactions,
  analyzeSpending,
} from '../../tools/domains/finance/plaid.js';
import {
  analyzeBillsFromTransactions,
  analyzeIncomeFromTransactions,
  analyzeSubscriptionCreepFromTransactions,
} from './prediction/recurring-detection.js';
import {
  analyzeSpendingAnomalies,
  computeCashFlowForecast,
} from './prediction/cash-flow-and-anomalies.js';
import {
  calculateGoalProgress,
  pickSuperhumanMoment,
  selectFinancialInsight,
} from './prediction/goals-and-insights.js';
import type {
  Bill,
  CashFlowForecast,
  CashFlowWarning,
  FinancialInsight,
  GoalProgress,
  IncomeSource,
  SavingsGoal,
  SpendingAnomaly,
  SubscriptionCreep,
  UserFinancialState,
} from './prediction/types.js';

export type { Bill, CashFlowWarning, GoalProgress, IncomeSource, SavingsGoal, SubscriptionCreep };

const log = createLogger({ module: 'FinancePrediction' });
const userFinancialState = new Map<string, UserFinancialState>();

function getDateWindow(daysBack: number): { start: string; end: string } {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - daysBack);
  return {
    start: startDate.toISOString().split('T')[0],
    end: endDate.toISOString().split('T')[0],
  };
}

function getOrCreateState(userId: string): UserFinancialState {
  let state = userFinancialState.get(userId);
  if (!state) {
    state = {
      userId,
      lastSync: new Date(0),
      bills: [],
      income: [],
      subscriptions: null,
      goals: [],
      baselineSpending: {},
      anomalies: [],
    };
    userFinancialState.set(userId, state);
  }
  return state;
}

/**
 * Detect recurring bills from transaction history
 */
export async function detectBills(userId: string): Promise<Bill[]> {
  const accessToken = await getStoredAccessToken(userId);
  if (!accessToken) return [];

  try {
    const { start, end } = getDateWindow(90);
    const transactions = await getTransactions(accessToken, start, end, 500);
    const bills = analyzeBillsFromTransactions(transactions);

    const state = getOrCreateState(userId);
    state.bills = bills;
    state.lastSync = new Date();

    log.debug({ userId, billCount: bills.length }, 'Bills detected');
    return bills;
  } catch (error) {
    log.error({ error: String(error), userId }, 'Bill detection failed');
    return [];
  }
}

/**
 * Detect recurring income from transaction history
 */
export async function detectIncome(userId: string): Promise<IncomeSource[]> {
  const accessToken = await getStoredAccessToken(userId);
  if (!accessToken) return [];

  try {
    const { start, end } = getDateWindow(90);
    const transactions = await getTransactions(accessToken, start, end, 500);
    const income = analyzeIncomeFromTransactions(transactions);

    const state = getOrCreateState(userId);
    state.income = income;

    log.debug({ userId, incomeCount: income.length }, 'Income sources detected');
    return income;
  } catch (error) {
    log.error({ error: String(error), userId }, 'Income detection failed');
    return [];
  }
}

/** @public Predict cash flow for upcoming days; handler.ts reads it via a module spread. */
export async function predictCashFlow(
  userId: string,
  daysOut = 14
): Promise<CashFlowForecast | null> {
  const accessToken = await getStoredAccessToken(userId);
  if (!accessToken) return null;

  try {
    const accounts = await getAccountBalances(accessToken);
    const currentBalance = accounts
      .filter((a) => a.type === 'depository')
      .reduce((sum, a) => sum + (a.balances.available ?? a.balances.current ?? 0), 0);

    const state = getOrCreateState(userId);
    if (state.bills.length === 0) await detectBills(userId);
    if (state.income.length === 0) await detectIncome(userId);

    return computeCashFlowForecast({
      currentBalance,
      daysOut,
      income: state.income,
      bills: state.bills,
    });
  } catch (error) {
    log.error({ error: String(error), userId }, 'Cash flow prediction failed');
    return null;
  }
}

/** @public Detect unusual spending patterns; handler.ts reads it via a module spread. */
export async function detectAnomalies(userId: string): Promise<SpendingAnomaly[]> {
  const accessToken = await getStoredAccessToken(userId);
  if (!accessToken) return [];

  try {
    const { start, end } = getDateWindow(60);
    const transactions = await getTransactions(accessToken, start, end, 500);

    const midpoint = new Date();
    midpoint.setDate(midpoint.getDate() - 30);

    const recentTxns = transactions.filter((t) => new Date(t.date) >= midpoint);
    const historicalTxns = transactions.filter((t) => new Date(t.date) < midpoint);

    const recentAnalysis = analyzeSpending(recentTxns);
    const historicalAnalysis = analyzeSpending(historicalTxns);
    const anomalies = analyzeSpendingAnomalies(recentTxns, recentAnalysis, historicalAnalysis);

    const state = getOrCreateState(userId);
    state.anomalies = anomalies;
    state.baselineSpending = Object.fromEntries(
      Object.entries(historicalAnalysis.byCategory).map(([k, v]) => [k, v.total])
    );

    log.debug({ userId, anomalyCount: anomalies.length }, 'Anomalies detected');
    return anomalies;
  } catch (error) {
    log.error({ error: String(error), userId }, 'Anomaly detection failed');
    return [];
  }
}

/**
 * Detect subscription services and creep over time
 */
export async function detectSubscriptionCreep(userId: string): Promise<SubscriptionCreep | null> {
  const accessToken = await getStoredAccessToken(userId);
  if (!accessToken) return null;

  try {
    const { start, end } = getDateWindow(90);
    const transactions = await getTransactions(accessToken, start, end, 500);
    const result = analyzeSubscriptionCreepFromTransactions(transactions);

    const state = getOrCreateState(userId);
    state.subscriptions = result;

    log.debug(
      { userId, subCount: result.subscriptions.length, total: result.totalMonthly },
      'Subscription creep analyzed'
    );
    return result;
  } catch (error) {
    log.error({ error: String(error), userId }, 'Subscription detection failed');
    return null;
  }
}

/**
 * Create a savings goal
 */
export function createSavingsGoal(
  userId: string,
  name: string,
  targetAmount: number,
  targetDate: Date,
  currentAmount = 0
): SavingsGoal {
  const state = getOrCreateState(userId);
  const monthsRemaining = Math.max(
    1,
    (targetDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24 * 30)
  );

  const goal: SavingsGoal = {
    id: `goal_${Date.now()}`,
    name,
    targetAmount,
    currentAmount,
    targetDate,
    monthlyContribution: (targetAmount - currentAmount) / monthsRemaining,
  };

  state.goals.push(goal);
  log.debug({ userId, goalId: goal.id, name }, 'Savings goal created');
  return goal;
}

/**
 * Update progress on a savings goal
 */
export function updateGoalProgress(
  userId: string,
  goalId: string,
  newAmount: number
): GoalProgress | null {
  const state = userFinancialState.get(userId);
  if (!state) return null;

  const goal = state.goals.find((g) => g.id === goalId);
  if (!goal) return null;

  goal.currentAmount = newAmount;
  return calculateGoalProgress(goal);
}

/** @public Generate financial insight for context injection; handler.ts reads it via a module spread. */
export async function generateFinancialInsight(userId: string): Promise<FinancialInsight | null> {
  const cashFlow = await predictCashFlow(userId, 7);
  return selectFinancialInsight(cashFlow, userFinancialState.get(userId));
}

function generateSuperhumanMoment(userId: string): string | null {
  const state = userFinancialState.get(userId);
  if (!state) return null;
  return pickSuperhumanMoment(state);
}

export default {
  detectBills,
  detectIncome,
  predictCashFlow,
  detectAnomalies,
  detectSubscriptionCreep,
  createSavingsGoal,
  updateGoalProgress,
  generateFinancialInsight,
  generateSuperhumanMoment,
};

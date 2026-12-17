/**
 * Spending analysis, budget management, 50/30/20 rule, and Plaid spending commentary handlers.
 *
 * @module tools/domains/finance/financial-habits/spending-budget-handlers
 */

import {
  analyzeSpendingFromBudget,
  findSpendingLeaksFromStore,
} from '../../../financial-habits/helpers.js';
import type {
  BudgetData,
  SavingsGoalData,
  SpendingLimitData,
  SpendingTriggerData,
  SubscriptionData,
} from '../financial-habits.js';

export interface FinancialStoreHandle {
  loadUserData: (userId: string) => Promise<unknown>;
  getMainBudget: (userId: string) => BudgetData | undefined;
  setBudget: (userId: string, budget: BudgetData) => void;
  getActiveSavingsGoals: (userId: string) => SavingsGoalData[];
  setSavingsGoal: (userId: string, goal: SavingsGoalData) => void;
  getActiveSubscriptions: (userId: string) => SubscriptionData[];
  addSpendingTrigger: (userId: string, trigger: SpendingTriggerData) => void;
  getRecentSpendingTriggers: (userId: string, count: number) => SpendingTriggerData[];
  getUserSpendingTriggers: (userId: string) => SpendingTriggerData[];
  setSpendingLimit: (userId: string, limit: SpendingLimitData) => void;
  getUserSpendingLimits: (userId: string) => SpendingLimitData[];
  logSpendAgainstLimit: (
    userId: string,
    category: string,
    amount: number
  ) => SpendingLimitData | null;
}

export async function handleAnalyzeSpending(
  userId: string,
  timeframe: 'week' | 'month' | 'quarter' | 'year',
  store: FinancialStoreHandle
): Promise<string> {
  await store.loadUserData(userId);

  const budget = store.getMainBudget(userId);
  const spending = analyzeSpendingFromBudget(budget);

  if (spending.length === 0) {
    return `I don't have spending data yet. Want to set up a budget to start tracking?`;
  }

  let response = `📊 **Spending Breakdown (This ${timeframe})**\n\n`;

  for (const cat of spending) {
    const bar =
      '█'.repeat(Math.round(cat.percentage / 5)) + '░'.repeat(20 - Math.round(cat.percentage / 5));
    const trendIcon = cat.trend === 'up' ? '📈' : cat.trend === 'down' ? '📉' : '➡️';
    response += `**${cat.name}** ${trendIcon}\n`;
    response += `${bar} $${cat.amount} (${cat.percentage}%)\n\n`;
  }

  const total = spending.reduce((sum, s) => sum + s.amount, 0);
  response += `**Total:** $${total.toLocaleString()}`;

  return response;
}

export async function handleFindSpendingLeaks(
  userId: string,
  store: FinancialStoreHandle
): Promise<string> {
  await store.loadUserData(userId);

  const leaks = findSpendingLeaksFromStore(userId);

  if (leaks.length === 0) {
    return `Looking good! I don't see any obvious spending leaks. Your spending seems well-managed.`;
  }

  let response = `🔍 **Potential Spending Leaks Found:**\n\n`;
  for (const leak of leaks) {
    response += `• ${leak}\n`;
  }

  response += `\nWant me to dig deeper into any of these?`;

  return response;
}

export async function handleGetBudgetStatus(
  userId: string,
  store: FinancialStoreHandle,
  dayOfMonth: number
): Promise<string> {
  await store.loadUserData(userId);

  const budget = store.getMainBudget(userId);

  if (!budget) {
    return `You don't have a budget set up yet. Want me to help create one?`;
  }

  const percentUsed = Math.round((budget.spent / budget.monthlyLimit) * 100);
  const daysInMonth = 30;
  const expectedPercent = Math.round((dayOfMonth / daysInMonth) * 100);
  const status = percentUsed <= expectedPercent ? '✅ On track' : '⚠️ Ahead of pace';

  let response = `💰 **Budget Status: ${status}**\n\n`;
  response += `**Spent:** $${budget.spent.toLocaleString()} of $${budget.monthlyLimit.toLocaleString()}\n`;
  response += `**Remaining:** $${budget.remaining.toLocaleString()}\n`;
  response += `**Progress:** ${percentUsed}% used (${expectedPercent}% expected by today)\n\n`;

  response += `**By Category:**\n`;
  for (const cat of budget.categories) {
    const catPercent = Math.round((cat.spent / cat.limit) * 100);
    const statusIcon = catPercent > 100 ? '🔴' : catPercent > 80 ? '🟡' : '🟢';
    response += `${statusIcon} ${cat.name}: $${cat.spent}/$${cat.limit}\n`;
  }

  return response;
}

export async function handleCreateBudget(
  userId: string,
  category: string,
  monthlyLimit: number,
  isEssential: boolean,
  store: FinancialStoreHandle,
  nowIso: string,
  logInfo: (data: Record<string, unknown>, msg: string) => void
): Promise<string> {
  await store.loadUserData(userId);

  let budget = store.getMainBudget(userId);

  if (!budget) {
    budget = {
      id: `budget_main_${userId}`,
      userId,
      name: 'Monthly Budget',
      monthlyLimit: 0,
      spent: 0,
      remaining: 0,
      categories: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const existingIndex = budget.categories.findIndex(
    (c) => c.name.toLowerCase() === category.toLowerCase()
  );

  if (existingIndex >= 0) {
    budget.categories[existingIndex].limit = monthlyLimit;
    budget.categories[existingIndex].isEssential = isEssential;
  } else {
    budget.categories.push({
      name: category,
      limit: monthlyLimit,
      spent: 0,
      color: `#${Math.floor(Math.random() * 16777215)
        .toString(16)
        .padStart(6, '0')}`,
      isEssential,
    });
  }

  budget.monthlyLimit = budget.categories.reduce((sum, c) => sum + c.limit, 0);
  budget.remaining = budget.monthlyLimit - budget.spent;

  store.setBudget(userId, budget);
  logInfo({ userId, category, monthlyLimit }, '📋 Budget updated (persisted)');

  return `✅ Budget set: **${category}** - $${monthlyLimit}/month\n\nYour total monthly budget is now $${budget.monthlyLimit.toLocaleString()}.`;
}

export function handleApply503020Rule(monthlyIncome: number): string {
  const needs = monthlyIncome * 0.5;
  const wants = monthlyIncome * 0.3;
  const savings = monthlyIncome * 0.2;

  let response = `📊 **50/30/20 Budget for $${monthlyIncome.toLocaleString()}/month**\n\n`;

  response += `**50% Needs: $${needs.toLocaleString()}**\n`;
  response += `Housing, utilities, groceries, insurance, minimum debt payments\n\n`;

  response += `**30% Wants: $${wants.toLocaleString()}**\n`;
  response += `Dining out, entertainment, hobbies, subscriptions, shopping\n\n`;

  response += `**20% Savings: $${savings.toLocaleString()}**\n`;
  response += `Emergency fund, retirement, debt payoff (above minimums), goals\n\n`;

  response += `This is a starting point - adjust based on your life! High cost of living area? Maybe 60/20/20. Aggressive debt payoff? Try 50/20/30 with 30% to debt.`;

  return response;
}

export function formatActualSpendingCommentary(
  formatted: string,
  byCategory: Record<string, { total: number }>,
  recurringCount: number
): string {
  let mayaComment = '\n\n';
  const topCategory = Object.entries(byCategory).sort((a, b) => b[1].total - a[1].total)[0];

  if (topCategory) {
    mayaComment += `Looking at this, your biggest spending area is ${topCategory[0]}. `;
    if (recurringCount > 3) {
      mayaComment += `I also notice you have quite a few recurring charges - worth reviewing to see if they're all serving you.\n\n`;
    }
    mayaComment += `Want to dig into any particular category? No judgment - just awareness!`;
  }

  return formatted + mayaComment;
}

/**
 * Financial Habits Tools - spending-budget-tools
 */

import { z } from 'zod';
import { getLogger, getUserId } from '../../../utils/tool-helpers.js';
import {
  fetchTransactions,
  analyzeSpending as analyzeRealSpending,
  formatSpendingForSpeech,
} from '../plaid.js';
import { isoDay as day, readCallerBank } from '../plaid-caller.js';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import {
  analyzeSpendingFromBudget,
  findSpendingLeaksFromStore,
} from '../../../financial-habits/helpers.js';
import type { FinancialHabitsDeps } from '../financial-habits.js';

function build_analyzeSpending(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('analyzeSpending'),
    parameters: z.object({
      timeframe: z
        .enum(['week', 'month', 'quarter', 'year'])
        .default('month')
        .describe('Time period to analyze'),
    }),
    execute: async ({ timeframe }, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      const budget = store.getMainBudget(userId);
      const spending = analyzeSpendingFromBudget(budget);

      if (spending.length === 0) {
        return `I don't have spending data yet. Want to set up a budget to start tracking?`;
      }

      let response = `📊 **Spending Breakdown (This ${timeframe})**\n\n`;

      for (const cat of spending) {
        const bar =
          '█'.repeat(Math.round(cat.percentage / 5)) +
          '░'.repeat(20 - Math.round(cat.percentage / 5));
        const trendIcon = cat.trend === 'up' ? '📈' : cat.trend === 'down' ? '📉' : '➡️';
        response += `**${cat.name}** ${trendIcon}\n`;
        response += `${bar} $${cat.amount} (${cat.percentage}%)\n\n`;
      }

      const total = spending.reduce((sum, s) => sum + s.amount, 0);
      response += `**Total:** $${total.toLocaleString()}`;

      return response;
    },
  });
}

function build_findSpendingLeaks(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('findSpendingLeaks'),
    parameters: z.object({}),
    execute: async (_, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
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
    },
  });
}

function build_getBudgetStatus(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('getBudgetStatus'),
    parameters: z.object({}),
    execute: async (_, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      const budget = store.getMainBudget(userId);

      if (!budget) {
        return `You don't have a budget set up yet. Want me to help create one?`;
      }

      const percentUsed = Math.round((budget.spent / budget.monthlyLimit) * 100);
      const daysInMonth = 30;
      const dayOfMonth = deps.clock().getDate();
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
    },
  });
}

function build_createBudget(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('createBudget'),
    parameters: z.object({
      category: z.string().describe('Budget category name'),
      monthlyLimit: z.number().positive().describe('Monthly spending limit'),
      isEssential: z.boolean().default(false).describe('Is this an essential expense?'),
    }),
    execute: async ({ category, monthlyLimit, isEssential }, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      let budget = store.getMainBudget(userId);
      const now = deps.clock().toISOString();

      if (!budget) {
        budget = {
          id: `budget_main_${userId}`,
          userId,
          name: 'Monthly Budget',
          monthlyLimit: 0,
          spent: 0,
          remaining: 0,
          categories: [],
          createdAt: now,
          updatedAt: now,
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
      getLogger().info({ userId, category, monthlyLimit }, '📋 Budget updated (persisted)');

      return `✅ Budget set: **${category}** - $${monthlyLimit}/month\n\nYour total monthly budget is now $${budget.monthlyLimit.toLocaleString()}.`;
    },
  });
}

function build_apply503020Rule(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('apply503020Rule'),
    parameters: z.object({
      monthlyIncome: z.number().positive().describe('Monthly take-home income'),
    }),
    execute: async ({ monthlyIncome }) => {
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
    },
  });
}

function build_getActualSpending(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('getActualSpending'),
    parameters: z.object({
      period: z.enum(['week', 'month', 'quarter']).default('month'),
    }),
    execute: async ({ period }, opts) => {
      // Get real transactions for the call's own caller (plaid-caller.ts), never a model-supplied id
      const endDate = deps.clock();
      const startDate = deps.clock();
      if (period === 'week') startDate.setDate(startDate.getDate() - 7);
      else if (period === 'month') startDate.setMonth(startDate.getMonth() - 1);
      else startDate.setMonth(startDate.getMonth() - 3);

      const got = await readCallerBank(opts, `I don't have access to your actual bank data yet. Want to link your accounts? It takes about 30 seconds and lets me give you real insights instead of guesses!\n\nFor now, I can help you track spending manually or set up a budget based on what you tell me.`, (token) => fetchTransactions(token, day(startDate), day(endDate), 250)); // prettier-ignore
      if ('line' in got) return got.line;
      const transactions = got.data;

      if (transactions.length === 0) {
        return `I don't see any transactions for the past ${period}. This might be a new connection that's still syncing.`;
      }

      const analysis = analyzeRealSpending(transactions);
      const formatted = formatSpendingForSpeech(
        analysis,
        period === 'week'
          ? 'the past week'
          : period === 'month'
            ? 'the past month'
            : 'the past 3 months'
      );

      // Add Maya's warm commentary
      let mayaComment = '\n\n';
      const topCategory = Object.entries(analysis.byCategory).sort(
        (a, b) => b[1].total - a[1].total
      )[0];

      if (topCategory) {
        mayaComment += `Looking at this, your biggest spending area is ${topCategory[0]}. `;
        if (analysis.recurringExpenses.length > 3) {
          mayaComment += `I also notice you have quite a few recurring charges - worth reviewing to see if they're all serving you.\n\n`;
        }
        mayaComment += `Want to dig into any particular category? No judgment - just awareness!`;
      }

      return formatted + mayaComment;
    },
  });
}

export function createSpendingBudgetTools(deps: FinancialHabitsDeps) {
  return {
    analyzeSpending: build_analyzeSpending(deps),
    findSpendingLeaks: build_findSpendingLeaks(deps),
    getBudgetStatus: build_getBudgetStatus(deps),
    createBudget: build_createBudget(deps),
    apply503020Rule: build_apply503020Rule(deps),
    getActualSpending: build_getActualSpending(deps),
  };
}

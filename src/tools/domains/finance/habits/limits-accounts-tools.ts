/**
 * Financial Habits Tools - limits-accounts-tools
 */

import { z } from 'zod';
import { getLogger, getUserId } from '../../../utils/tool-helpers.js';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import type { FinancialHabitsDeps, SpendingLimitData } from '../financial-habits.js';

function build_recommendSavingsAccounts(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('recommendSavingsAccounts'),
    parameters: z.object({
      savingsGoal: z
        .enum([
          'emergency-fund',
          'short-term',
          'medium-term',
          'down-payment',
          'vacation',
          'general',
        ])
        .describe('What the savings is for'),
      amount: z.number().optional().describe('Amount to save'),
      timeframe: z
        .enum(['immediate', '3-6-months', '1-year', '2-5-years', '5-plus-years'])
        .optional(),
      riskTolerance: z.enum(['none', 'low', 'medium']).optional(),
    }),
    execute: async ({ savingsGoal, amount, timeframe, riskTolerance = 'none' }) => {
      let response = `💰 **Savings Account Recommendations**\n\n`;
      response += `**Goal:** ${savingsGoal.replace('-', ' ')}\n`;
      if (amount) response += `**Amount:** $${amount.toLocaleString()}\n`;
      if (timeframe) response += `**Timeframe:** ${timeframe.replace('-', ' ')}\n\n`;

      // Base recommendations
      const recommendations = [];

      // Emergency fund is special
      if (savingsGoal === 'emergency-fund') {
        recommendations.push({
          type: 'High-Yield Savings Account (HYSA)',
          why: 'Instant access, FDIC insured, earning 4-5% APY',
          examples: 'Marcus, Ally, Discover, Capital One 360',
          rate: '4.0-5.0% APY',
          liquidity: 'Instant',
          best_for: '3-6 months of expenses',
        });
        response += `**For Emergency Funds:**\n`;
        response += `Your emergency fund needs to be:\n`;
        response += `• ✅ Instantly accessible (no penalties)\n`;
        response += `• ✅ FDIC insured (safe)\n`;
        response += `• ✅ Earning something (not a checking account)\n\n`;
      }

      // Short-term (under 1 year)
      if (
        ['short-term', 'vacation', 'general'].includes(savingsGoal) ||
        timeframe === 'immediate' ||
        timeframe === '3-6-months'
      ) {
        recommendations.push({
          type: 'High-Yield Savings Account (HYSA)',
          why: 'No lock-up, good rates, easy access',
          examples: 'Marcus (Goldman Sachs), Ally Bank, Discover',
          rate: '4.0-5.0% APY',
          liquidity: 'Instant',
          best_for: 'Money you might need anytime',
        });
      }

      // Medium-term (1-2 years)
      if (timeframe === '1-year' || savingsGoal === 'medium-term') {
        recommendations.push({
          type: 'CD (Certificate of Deposit)',
          why: 'Guaranteed rate, slightly higher than HYSA',
          examples: 'Any bank - shop around for best rates',
          rate: '4.5-5.5% APY',
          liquidity: 'Locked (early withdrawal penalty)',
          best_for: "Money you KNOW you won't need for 6-12 months",
        });
        recommendations.push({
          type: 'No-Penalty CD',
          why: 'CD rates with HYSA flexibility',
          examples: 'Ally, Marcus, CIT Bank',
          rate: '4.0-4.5% APY',
          liquidity: 'Flexible after 7 days',
          best_for: 'Best of both worlds',
        });
      }

      // Longer-term / down payment
      if (timeframe === '2-5-years' || savingsGoal === 'down-payment') {
        recommendations.push({
          type: 'CD Ladder',
          why: 'Maximize rates while maintaining some liquidity',
          examples: 'Split across 1, 2, 3-year CDs at any bank',
          rate: '4.5-5.5% APY blended',
          liquidity: 'Staggered access',
          best_for: '2-5 year goals',
        });
        recommendations.push({
          type: 'I-Bonds (Treasury)',
          why: 'Inflation-protected, tax advantages',
          examples: 'TreasuryDirect.gov only',
          rate: 'Inflation rate + fixed (currently ~5%)',
          liquidity: '1-year lockup, then flexible',
          best_for: 'Down payment in 2+ years',
        });
      }

      // Long-term
      if (timeframe === '5-plus-years') {
        recommendations.push({
          type: 'I-Bonds + Brokerage',
          why: 'For 5+ years, consider some market exposure',
          examples: 'I-Bonds at Treasury + index funds at Fidelity/Vanguard',
          rate: 'Variable (potentially higher)',
          liquidity: 'Variable',
          best_for: 'Long-term goals you can ride out volatility for',
        });
      }

      response += `**My Recommendations:**\n\n`;
      for (const rec of recommendations) {
        response += `**${rec.type}**\n`;
        response += `• Why: ${rec.why}\n`;
        response += `• Examples: ${rec.examples}\n`;
        response += `• Current rates: ${rec.rate}\n`;
        response += `• Access: ${rec.liquidity}\n`;
        response += `• Best for: ${rec.best_for}\n\n`;
      }

      response += `**Maya's Take:** For most people, a HYSA is the right starting point. Get that set up first, THEN optimize with CDs or I-Bonds if you want. Don't let perfect be the enemy of good!\n\n`;
      response += `Want me to help you figure out how much to put where?`;

      return response;
    },
  });
}

function build_setSpendingLimit(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('setSpendingLimit'),
    parameters: z.object({
      category: z
        .string()
        .describe('Spending category (e.g., "dining out", "shopping", "entertainment")'),
      weeklyLimit: z.number().optional().describe('Weekly spending limit'),
      monthlyLimit: z.number().optional().describe('Monthly spending limit'),
      alertAt: z
        .number()
        .optional()
        .describe('Alert when this percentage is reached (e.g., 80 for 80%)'),
    }),
    execute: async ({ category, weeklyLimit, monthlyLimit, alertAt = 80 }, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      const now = deps.clock().toISOString();
      const limit: SpendingLimitData = {
        id: `limit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        userId,
        category,
        weeklyLimit,
        monthlyLimit,
        alertAtPercent: alertAt,
        currentWeekSpend: 0,
        currentMonthSpend: 0,
        lastWeekReset: now,
        lastMonthReset: now,
        createdAt: now,
        updatedAt: now,
      };

      store.setSpendingLimit(userId, limit);
      getLogger().info(
        { userId, category, weeklyLimit, monthlyLimit },
        '🚨 Spending limit set (persisted)'
      );

      let response = `🚨 **Spending Limit Set!**\n\n`;
      response += `**Category:** ${category}\n`;
      if (weeklyLimit) response += `**Weekly limit:** $${weeklyLimit}\n`;
      if (monthlyLimit) response += `**Monthly limit:** $${monthlyLimit}\n`;
      response += `**Alert at:** ${alertAt}% of limit\n\n`;

      // Calculate daily allowance
      if (weeklyLimit) {
        const daily = weeklyLimit / 7;
        response += `**Daily pace:** $${daily.toFixed(0)}/day to stay on track\n`;
      }
      if (monthlyLimit) {
        const daily = monthlyLimit / 30;
        const weekly = monthlyLimit / 4;
        response += `**Weekly pace:** $${weekly.toFixed(0)}/week\n`;
        response += `**Daily pace:** $${daily.toFixed(0)}/day\n`;
      }

      response += `\nI'll help you track against this limit. Just tell me when you spend on ${category} and I'll let you know how you're doing!\n\n`;
      response += `**Tip:** Limits work best when paired with a why. Why this category? What will you do with the money you save?`;

      return response;
    },
  });
}

function build_checkSpendingAgainstLimits(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('checkSpendingAgainstLimits'),
    parameters: z.object({
      category: z.string().optional().describe('Specific category to check, or all'),
    }),
    execute: async ({ category }, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      const limits = store.getUserSpendingLimits(userId);

      if (limits.length === 0) {
        return `You don't have any spending limits set up yet. Want to create one? It helps to have guardrails on categories that tend to get away from you.`;
      }

      const toCheck = category
        ? limits.filter((l) => l.category.toLowerCase().includes(category.toLowerCase()))
        : limits;

      if (toCheck.length === 0) {
        return `I don't have a limit set for "${category}". Your current limits are: ${limits.map((l) => l.category).join(', ')}. Want to add one?`;
      }

      let response = `📊 **Spending Limit Check**\n\n`;

      for (const limit of toCheck) {
        response += `**${limit.category}**\n`;

        if (limit.weeklyLimit) {
          const weekPercent = Math.round((limit.currentWeekSpend / limit.weeklyLimit) * 100);
          const weekStatus =
            weekPercent >= 100 ? '🔴' : weekPercent >= limit.alertAtPercent ? '🟡' : '🟢';
          response += `${weekStatus} This week: $${limit.currentWeekSpend} / $${limit.weeklyLimit} (${weekPercent}%)\n`;
          response += `   Remaining: $${Math.max(0, limit.weeklyLimit - limit.currentWeekSpend)}\n`;
        }

        if (limit.monthlyLimit) {
          const monthPercent = Math.round((limit.currentMonthSpend / limit.monthlyLimit) * 100);
          const monthStatus =
            monthPercent >= 100 ? '🔴' : monthPercent >= limit.alertAtPercent ? '🟡' : '🟢';
          response += `${monthStatus} This month: $${limit.currentMonthSpend} / $${limit.monthlyLimit} (${monthPercent}%)\n`;
          response += `   Remaining: $${Math.max(0, limit.monthlyLimit - limit.currentMonthSpend)}\n`;
        }

        response += '\n';
      }

      // Day of month context
      const dayOfMonth = deps.clock().getDate();
      const daysInMonth = new Date(
        deps.clock().getFullYear(),
        deps.clock().getMonth() + 1,
        0
      ).getDate();
      const expectedPercent = Math.round((dayOfMonth / daysInMonth) * 100);
      response += `We're ${expectedPercent}% through the month. Keep that in mind when checking your pace!`;

      return response;
    },
  });
}

export function createLimitsAccountsTools(deps: FinancialHabitsDeps) {
  return {
    recommendSavingsAccounts: build_recommendSavingsAccounts(deps),
    setSpendingLimit: build_setSpendingLimit(deps),
    checkSpendingAgainstLimits: build_checkSpendingAgainstLimits(deps),
  };
}

/**
 * Savings account recommendations and spending limits & alerts handlers.
 *
 * @module tools/domains/finance/financial-habits/account-limit-handlers
 */

import type { SpendingLimitData } from '../financial-habits.js';
import type { FinancialStoreHandle } from './spending-budget-handlers.js';

export function handleRecommendSavingsAccounts(params: {
  savingsGoal:
    'emergency-fund' | 'short-term' | 'medium-term' | 'down-payment' | 'vacation' | 'general';
  amount?: number;
  timeframe?: 'immediate' | '3-6-months' | '1-year' | '2-5-years' | '5-plus-years';
}): string {
  const { savingsGoal, amount, timeframe } = params;
  let response = `💰 **Savings Account Recommendations**\n\n`;
  response += `**Goal:** ${savingsGoal.replace('-', ' ')}\n`;
  if (amount) response += `**Amount:** $${amount.toLocaleString()}\n`;
  if (timeframe) response += `**Timeframe:** ${timeframe.replace('-', ' ')}\n\n`;

  const recommendations = [];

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
}

export async function handleSetSpendingLimit(
  userId: string,
  params: {
    category: string;
    weeklyLimit?: number;
    monthlyLimit?: number;
    alertAt?: number;
  },
  store: FinancialStoreHandle,
  nowMs: number,
  nowIso: string,
  logInfo: (data: Record<string, unknown>, msg: string) => void
): Promise<string> {
  await store.loadUserData(userId);

  const { category, weeklyLimit, monthlyLimit, alertAt = 80 } = params;
  const limit: SpendingLimitData = {
    id: `limit_${nowMs}_${Math.random().toString(36).substring(2, 7)}`,
    userId,
    category,
    weeklyLimit,
    monthlyLimit,
    alertAtPercent: alertAt,
    currentWeekSpend: 0,
    currentMonthSpend: 0,
    lastWeekReset: nowIso,
    lastMonthReset: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.setSpendingLimit(userId, limit);
  logInfo({ userId, category, weeklyLimit, monthlyLimit }, '🚨 Spending limit set (persisted)');

  let response = `🚨 **Spending Limit Set!**\n\n`;
  response += `**Category:** ${category}\n`;
  if (weeklyLimit) response += `**Weekly limit:** $${weeklyLimit}\n`;
  if (monthlyLimit) response += `**Monthly limit:** $${monthlyLimit}\n`;
  response += `**Alert at:** ${alertAt}% of limit\n\n`;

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
}

export async function handleCheckSpendingAgainstLimits(
  userId: string,
  category: string | undefined,
  store: FinancialStoreHandle,
  monthClock: { dayOfMonth: number; daysInMonth: number }
): Promise<string> {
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

  const expectedPercent = Math.round((monthClock.dayOfMonth / monthClock.daysInMonth) * 100);
  response += `We're ${expectedPercent}% through the month. Keep that in mind when checking your pace!`;

  return response;
}

export async function handleLogSpendingAgainstLimit(
  userId: string,
  category: string,
  amount: number,
  description: string | undefined,
  store: FinancialStoreHandle
): Promise<string> {
  await store.loadUserData(userId);

  const updatedLimit = store.logSpendAgainstLimit(userId, category, amount);

  if (!updatedLimit) {
    return `I logged that $${amount} purchase${description ? ` (${description})` : ''}, but you don't have a limit set for "${category}". Want to set one?`;
  }

  let response = `✅ **Logged:** $${amount} ${updatedLimit.category}${description ? ` - ${description}` : ''}\n\n`;

  if (updatedLimit.weeklyLimit) {
    const weekPercent = Math.round(
      (updatedLimit.currentWeekSpend / updatedLimit.weeklyLimit) * 100
    );
    const weekRemaining = updatedLimit.weeklyLimit - updatedLimit.currentWeekSpend;

    if (weekPercent >= 100) {
      response += `🔴 **Weekly limit reached!** You're $${Math.abs(weekRemaining).toFixed(0)} over.\n`;
    } else if (weekPercent >= updatedLimit.alertAtPercent) {
      response += `🟡 **Heads up:** ${weekPercent}% of weekly ${updatedLimit.category} budget used. $${weekRemaining.toFixed(0)} left.\n`;
    } else {
      response += `🟢 Weekly: $${weekRemaining.toFixed(0)} remaining (${100 - weekPercent}%)\n`;
    }
  }

  if (updatedLimit.monthlyLimit) {
    const monthPercent = Math.round(
      (updatedLimit.currentMonthSpend / updatedLimit.monthlyLimit) * 100
    );
    const monthRemaining = updatedLimit.monthlyLimit - updatedLimit.currentMonthSpend;

    if (monthPercent >= 100) {
      response += `🔴 **Monthly limit reached!** You're $${Math.abs(monthRemaining).toFixed(0)} over.\n`;
    } else if (monthPercent >= updatedLimit.alertAtPercent) {
      response += `🟡 **Heads up:** ${monthPercent}% of monthly ${updatedLimit.category} budget used. $${monthRemaining.toFixed(0)} left.\n`;
    } else {
      response += `🟢 Monthly: $${monthRemaining.toFixed(0)} remaining (${100 - monthPercent}%)\n`;
    }
  }

  return response;
}

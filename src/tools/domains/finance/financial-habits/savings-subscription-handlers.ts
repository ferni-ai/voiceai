/**
 * Savings goals, subscription auditing, and savings challenge handlers.
 *
 * @module tools/domains/finance/financial-habits/savings-subscription-handlers
 */

import type { SavingsGoalData } from '../financial-habits.js';
import type { FinancialStoreHandle } from './spending-budget-handlers.js';

export async function handleGetSavingsGoals(
  userId: string,
  store: FinancialStoreHandle,
  nowMs: number
): Promise<string> {
  await store.loadUserData(userId);

  const goals = store.getActiveSavingsGoals(userId);

  if (goals.length === 0) {
    return `You don't have any savings goals set up yet. Want to create one? I recommend starting with an emergency fund!`;
  }

  let response = `🎯 **Savings Goals**\n\n`;

  for (const goal of goals) {
    const progress = Math.round((goal.currentAmount / goal.targetAmount) * 100);
    const bar = '█'.repeat(Math.round(progress / 5)) + '░'.repeat(20 - Math.round(progress / 5));
    const priorityIcon = goal.priority === 'high' ? '🔴' : goal.priority === 'medium' ? '🟡' : '🟢';

    response += `**${goal.name}** ${priorityIcon}${goal.isEmergencyFund ? ' 🛡️' : ''}\n`;
    response += `${bar} ${progress}%\n`;
    response += `$${goal.currentAmount.toLocaleString()} / $${goal.targetAmount.toLocaleString()}\n`;

    if (goal.deadline) {
      const deadline = new Date(goal.deadline);
      const daysLeft = Math.ceil((deadline.getTime() - nowMs) / (1000 * 60 * 60 * 24));
      response += `⏰ ${daysLeft} days left\n`;
    }

    response += `Contributing: $${goal.monthlyContribution}/month\n\n`;
  }

  return response;
}

export async function handleCreateSavingsGoal(
  userId: string,
  params: {
    name: string;
    targetAmount: number;
    deadline?: string;
    monthlyContribution: number;
    priority: 'high' | 'medium' | 'low';
    isEmergencyFund: boolean;
  },
  store: FinancialStoreHandle,
  nowMs: number,
  nowIso: string,
  logInfo: (data: Record<string, unknown>, msg: string) => void
): Promise<string> {
  await store.loadUserData(userId);

  const { name, targetAmount, deadline, monthlyContribution, priority, isEmergencyFund } = params;
  const id = `goal_${nowMs}_${Math.random().toString(36).substring(2, 7)}`;

  const goal: SavingsGoalData = {
    id,
    userId,
    name,
    targetAmount,
    currentAmount: 0,
    deadline: deadline ? new Date(deadline).toISOString() : undefined,
    monthlyContribution,
    priority,
    isEmergencyFund,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.setSavingsGoal(userId, goal);
  logInfo(
    { userId, name, targetAmount, monthlyContribution },
    '🎯 Savings goal created (persisted)'
  );

  const monthsToGoal = Math.ceil(targetAmount / monthlyContribution);

  let response = `🎯 **New Savings Goal Created!**\n\n`;
  response += `**${name}**\n`;
  response += `Target: $${targetAmount.toLocaleString()}\n`;
  response += `Monthly contribution: $${monthlyContribution}\n`;
  response += `Estimated time: ${monthsToGoal} months\n`;

  if (isEmergencyFund) {
    response += `\n🛡️ Great choice starting with an emergency fund! This is the foundation of financial security.`;
  }

  return response;
}

export async function handleAuditSubscriptions(
  userId: string,
  store: FinancialStoreHandle
): Promise<string> {
  await store.loadUserData(userId);

  const subs = store.getActiveSubscriptions(userId);

  if (subs.length === 0) {
    return `I don't have any subscriptions tracked. Want to add some?`;
  }

  const monthlyTotal = subs.reduce((sum, s) => {
    if (s.frequency === 'yearly') return sum + s.amount / 12;
    if (s.frequency === 'weekly') return sum + s.amount * 4;
    return sum + s.amount;
  }, 0);

  const yearlyTotal = monthlyTotal * 12;

  let response = `📱 **Subscription Audit**\n\n`;
  response += `**Total:** $${monthlyTotal.toFixed(2)}/month ($${yearlyTotal.toFixed(2)}/year)\n\n`;

  const byUsefulness = {
    essential: subs.filter((s) => s.usefulness === 'essential'),
    'nice-to-have': subs.filter((s) => s.usefulness === 'nice-to-have'),
    unused: subs.filter((s) => s.usefulness === 'unused'),
    unknown: subs.filter((s) => s.usefulness === 'unknown'),
  };

  if (byUsefulness.essential.length > 0) {
    response += `**✅ Essential:**\n`;
    for (const s of byUsefulness.essential) {
      response += `• ${s.name}: $${s.amount}/${s.frequency}\n`;
    }
    response += '\n';
  }

  if (byUsefulness['nice-to-have'].length > 0) {
    response += `**🟡 Nice to Have:**\n`;
    for (const s of byUsefulness['nice-to-have']) {
      response += `• ${s.name}: $${s.amount}/${s.frequency}\n`;
    }
    response += '\n';
  }

  if (byUsefulness.unused.length > 0) {
    const unusedTotal = byUsefulness.unused.reduce((sum, s) => sum + s.amount, 0);
    response += `**🔴 Unused (Potential savings: $${unusedTotal.toFixed(2)}/month):**\n`;
    for (const s of byUsefulness.unused) {
      response += `• ${s.name}: $${s.amount}/${s.frequency}\n`;
    }
    response += '\n';
  }

  if (byUsefulness.unknown.length > 0) {
    response += `**❓ Need to evaluate:**\n`;
    for (const s of byUsefulness.unknown) {
      response += `• ${s.name}: $${s.amount}/${s.frequency}\n`;
    }
  }

  return response;
}

export function handleStartSavingsChallenge(
  challengeType: '52-week' | 'no-spend' | 'round-up' | 'spare-change' | 'weather' | 'custom',
  goal?: number
): string {
  switch (challengeType) {
    case '52-week':
      return (
        `🎯 **52-Week Money Challenge**\n\n` +
        `**How it works:**\n` +
        `• Week 1: Save $1\n` +
        `• Week 2: Save $2\n` +
        `• Week 3: Save $3\n` +
        `• ...and so on!\n\n` +
        `**Total saved after 1 year:** $1,378! 💰\n\n` +
        `**Pro tip:** Start with week 52 ($52) and work backwards. December is expensive, so lighter savings then helps!\n\n` +
        `**Alternative:** Save any week's amount you want each week. Feeling flush? Do a high week. Tight month? Do a low week. Same total, more flexible.`
      );

    case 'no-spend':
      return (
        `🚫 **No-Spend Day Challenge**\n\n` +
        `**Goal:** Have as many $0 spending days as possible!\n\n` +
        `**What counts:**\n` +
        `• ✅ No-spend: Nothing but bills/subscriptions\n` +
        `• ❌ Spend day: Any discretionary purchase\n\n` +
        `**Target levels:**\n` +
        `• Beginner: 10 no-spend days/month\n` +
        `• Intermediate: 15 no-spend days/month\n` +
        `• Expert: 20 no-spend days/month\n\n` +
        `**Track it:** Mark calendar with ✅ or ❌. Watch the pattern!`
      );

    case 'round-up':
      return (
        `🔄 **Round-Up Challenge**\n\n` +
        `**How it works:** Every purchase, "round up" to the next dollar and save the difference.\n\n` +
        `**Example:**\n` +
        `• Coffee: $4.50 → Round to $5 → Save $0.50\n` +
        `• Groceries: $67.23 → Round to $68 → Save $0.77\n\n` +
        `**Typical savings:** $30-50/month without noticing!\n\n` +
        `**Apps that do this automatically:** Acorns, Qapital, Chime, many banks now offer this.\n\n` +
        `Want me to help you estimate how much you'd save based on your spending?`
      );

    case 'spare-change':
      return (
        `💵 **Spare Bills Challenge**\n\n` +
        `**How it works:** Every time you get a $5 bill (or $1 bill), save it. Don't spend it.\n\n` +
        `**Why it works:**\n` +
        `• $5s feel small but add up fast\n` +
        `• Creates awareness of cash spending\n` +
        `• Average: $100-200/month if you use cash\n\n` +
        `**Digital version:** Transfer $5 every time you would have gotten one (after coffee, small purchases, etc.)`
      );

    case 'weather':
      return (
        `🌡️ **Weather Savings Challenge**\n\n` +
        `**How it works:** Save the daily high temperature in cents or dollars!\n\n` +
        `**Example (in cents):**\n` +
        `• 72°F day → Save $0.72\n` +
        `• 85°F day → Save $0.85\n\n` +
        `**Example (in dollars):**\n` +
        `• 72°F day → Save $7.20\n` +
        `• 85°F day → Save $8.50\n\n` +
        `**Fun because:** Weather is random, so your savings feel like a game!\n` +
        `**Yearly estimate (cents version):** ~$250-300`
      );

    default: {
      let response = `🎯 **Custom Savings Challenge**\n\n`;
      if (goal) {
        const monthlyNeeded = goal / 12;
        const weeklyNeeded = goal / 52;
        response += `**Goal:** $${goal.toLocaleString()}\n\n`;
        response += `**To hit that in 1 year:**\n`;
        response += `• Monthly: $${monthlyNeeded.toFixed(0)}\n`;
        response += `• Weekly: $${weeklyNeeded.toFixed(0)}\n`;
        response += `• Daily: $${(goal / 365).toFixed(2)}\n\n`;
      }
      response += `We can design a challenge that fits your life. What motivates you - small daily wins or bigger weekly milestones?`;
      return response;
    }
  }
}

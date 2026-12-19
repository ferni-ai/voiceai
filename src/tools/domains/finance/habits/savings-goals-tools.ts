/**
 * Financial Habits Tools - savings-goals-tools
 */

import { z } from 'zod';
import { getLogger, getUserId } from '../../../utils/tool-helpers.js';
import { getToolDescription } from '../../../utils/tool-descriptions.js';
import type { FinancialHabitsDeps, SavingsGoalData } from '../financial-habits.js';

function build_getSavingsGoals(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('getSavingsGoals'),
    parameters: z.object({}),
    execute: async (_, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      const goals = store.getActiveSavingsGoals(userId);

      if (goals.length === 0) {
        return `You don't have any savings goals set up yet. Want to create one? I recommend starting with an emergency fund!`;
      }

      let response = `🎯 **Savings Goals**\n\n`;

      for (const goal of goals) {
        const progress = Math.round((goal.currentAmount / goal.targetAmount) * 100);
        const bar =
          '█'.repeat(Math.round(progress / 5)) + '░'.repeat(20 - Math.round(progress / 5));
        const priorityIcon =
          goal.priority === 'high' ? '🔴' : goal.priority === 'medium' ? '🟡' : '🟢';

        response += `**${goal.name}** ${priorityIcon}${goal.isEmergencyFund ? ' 🛡️' : ''}\n`;
        response += `${bar} ${progress}%\n`;
        response += `$${goal.currentAmount.toLocaleString()} / $${goal.targetAmount.toLocaleString()}\n`;

        if (goal.deadline) {
          const deadline = new Date(goal.deadline);
          const daysLeft = Math.ceil((deadline.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
          response += `⏰ ${daysLeft} days left\n`;
        }

        response += `Contributing: $${goal.monthlyContribution}/month\n\n`;
      }

      return response;
    },
  });
}

function build_createSavingsGoal(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('createSavingsGoal'),
    parameters: z.object({
      name: z.string().describe('Name of the goal (e.g., "Emergency Fund", "Vacation")'),
      targetAmount: z.number().positive().describe('Target amount to save'),
      deadline: z.string().optional().describe('Target date (e.g., "December 2025")'),
      monthlyContribution: z.number().positive().describe('How much to save per month'),
      priority: z.enum(['high', 'medium', 'low']).default('medium').describe('Priority level'),
      isEmergencyFund: z.boolean().default(false).describe('Is this an emergency fund?'),
    }),
    execute: async (
      { name, targetAmount, deadline, monthlyContribution, priority, isEmergencyFund },
      { ctx }
    ) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
      await store.loadUserData(userId);

      const now = deps.clock().toISOString();
      const id = `goal_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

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
        createdAt: now,
        updatedAt: now,
      };

      store.setSavingsGoal(userId, goal);
      getLogger().info(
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
    },
  });
}

function build_auditSubscriptions(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('auditSubscriptions'),
    parameters: z.object({}),
    execute: async (_, { ctx }) => {
      const userId = getUserId({ ctx });
      const store = deps.getFinancialStore();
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
    },
  });
}

function build_analyzeCashFlow(deps: FinancialHabitsDeps) {
  return deps.tool({
    description: getToolDescription('analyzeCashFlow'),
    parameters: z.object({
      payFrequency: z
        .enum(['weekly', 'biweekly', 'semi-monthly', 'monthly'])
        .describe('How often they get paid'),
      payDays: z.string().describe('When they get paid (e.g., "1st and 15th" or "every Friday")'),
      majorBills: z
        .array(
          z.object({
            name: z.string(),
            amount: z.number(),
            dueDay: z.number().describe('Day of month (1-31)'),
          })
        )
        .describe('Major recurring bills'),
    }),
    execute: async ({ payFrequency, payDays, majorBills }) => {
      // Group bills by week of month
      const week1 = majorBills.filter((b) => b.dueDay <= 7);
      const week2 = majorBills.filter((b) => b.dueDay > 7 && b.dueDay <= 14);
      const week3 = majorBills.filter((b) => b.dueDay > 14 && b.dueDay <= 21);
      const week4 = majorBills.filter((b) => b.dueDay > 21);

      const sumBills = (bills: typeof majorBills) => bills.reduce((sum, b) => sum + b.amount, 0);

      let response = `💸 **Cash Flow Analysis**\n\n`;
      response += `**Pay Schedule:** ${payFrequency} (${payDays})\n\n`;

      response += `**Bills by Week:**\n`;
      response += `Week 1 (1st-7th): $${sumBills(week1).toLocaleString()} - ${week1.map((b) => b.name).join(', ') || 'none'}\n`;
      response += `Week 2 (8th-14th): $${sumBills(week2).toLocaleString()} - ${week2.map((b) => b.name).join(', ') || 'none'}\n`;
      response += `Week 3 (15th-21st): $${sumBills(week3).toLocaleString()} - ${week3.map((b) => b.name).join(', ') || 'none'}\n`;
      response += `Week 4 (22nd-31st): $${sumBills(week4).toLocaleString()} - ${week4.map((b) => b.name).join(', ') || 'none'}\n\n`;

      const heaviestWeek = [
        { week: 1, total: sumBills(week1) },
        { week: 2, total: sumBills(week2) },
        { week: 3, total: sumBills(week3) },
        { week: 4, total: sumBills(week4) },
      ].sort((a, b) => b.total - a.total)[0];

      if (heaviestWeek.total > sumBills(majorBills) * 0.5) {
        response += `⚠️ **Issue:** Week ${heaviestWeek.week} has ${Math.round((heaviestWeek.total / sumBills(majorBills)) * 100)}% of your bills!\n\n`;
        response += `**Suggestions:**\n`;
        response += `• Call billers to move due dates (most will do this!)\n`;
        response += `• Spread bills across paychecks\n`;
        response += `• Build a one-month buffer so timing doesn't matter\n\n`;
      }

      response += `**Pro tip:** Many companies let you pick your due date! Call and ask to move bills to right after payday.`;

      return response;
    },
  });
}

export function createSavingsGoalsTools(deps: FinancialHabitsDeps) {
  return {
    getSavingsGoals: build_getSavingsGoals(deps),
    createSavingsGoal: build_createSavingsGoal(deps),
    auditSubscriptions: build_auditSubscriptions(deps),
    analyzeCashFlow: build_analyzeCashFlow(deps),
  };
}

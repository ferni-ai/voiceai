/**
 * Financial Habits Tools
 *
 * Tools for budgeting, spending analysis, savings goals,
 * and building healthy financial habits.
 *
 * ALL DATA PERSISTED TO FIRESTORE via FinancialStore.
 * Tool handlers live in `./financial-habits/*.ts`.
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { getLogger, getUserId } from '../../utils/tool-helpers.js';
import {
  fetchTransactions,
  analyzeSpending as analyzeRealSpending,
  formatSpendingForSpeech,
} from './plaid.js';
import { isoDay as day, readCallerBank } from './plaid-caller.js';
import {
  getFinancialStore,
  type BudgetData,
  type BudgetCategoryData,
  type SavingsGoalData,
  type SubscriptionData,
  type SpendingTriggerData,
  type SpendingLimitData,
} from '../../../services/stores/financial-store.js';
import type { SpendingCategory as _SpendingCategory } from '../../financial-habits/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import {
  formatActualSpendingCommentary,
  handleAnalyzeSpending,
  handleApply503020Rule,
  handleCreateBudget,
  handleFindSpendingLeaks,
  handleGetBudgetStatus,
} from './financial-habits/spending-budget-handlers.js';
import {
  handleAuditSubscriptions,
  handleCreateSavingsGoal,
  handleGetSavingsGoals,
  handleStartSavingsChallenge,
} from './financial-habits/savings-subscription-handlers.js';
import {
  handleAnalyzeCashFlow,
  handleCompareDebtStrategies,
  handleImpulseSpendingCheck,
  handleWeeklyCheckIn,
} from './financial-habits/debt-cashflow-handlers.js';
import {
  handleGetBillNegotiationScript,
  handleGetSpendingTriggerPatterns,
  handleLogSpendingTrigger,
} from './financial-habits/trigger-bill-handlers.js';
import {
  handleCheckSpendingAgainstLimits,
  handleLogSpendingAgainstLimit,
  handleRecommendSavingsAccounts,
  handleSetSpendingLimit,
} from './financial-habits/account-limit-handlers.js';
import {
  handleCreateSharedBudget,
  handleGetPartnerMoneyTalkGuide,
} from './financial-habits/shared-budget-handlers.js';

// Re-export types for backward compatibility
export type {
  BudgetData,
  BudgetCategoryData,
  SavingsGoalData,
  SubscriptionData,
  SpendingTriggerData,
  SpendingLimitData,
};

const logInfo = (data: Record<string, unknown>, msg: string): void => {
  getLogger().info(data, msg);
};
interface MonthClock {
  now: Date;
  dayOfMonth: number;
  daysInMonth: number;
}
function buildSpendingAndBudgetTools(readClock: () => MonthClock) {
  return {
    analyzeSpending: llm.tool({
      description: getToolDescription('analyzeSpending'),
      parameters: z.object({
        timeframe: z
          .enum(['week', 'month', 'quarter', 'year'])
          .default('month')
          .describe('Time period to analyze'),
      }),
      execute: async ({ timeframe }, { ctx }) =>
        handleAnalyzeSpending(getUserId({ ctx }), timeframe, getFinancialStore()),
    }),
    findSpendingLeaks: llm.tool({
      description: getToolDescription('findSpendingLeaks'),
      parameters: z.object({}),
      execute: async (_, { ctx }) =>
        handleFindSpendingLeaks(getUserId({ ctx }), getFinancialStore()),
    }),
    getBudgetStatus: llm.tool({
      description: getToolDescription('getBudgetStatus'),
      parameters: z.object({}),
      execute: async (_, { ctx }) =>
        handleGetBudgetStatus(getUserId({ ctx }), getFinancialStore(), readClock().dayOfMonth),
    }),
    createBudget: llm.tool({
      description: getToolDescription('createBudget'),
      parameters: z.object({
        category: z.string().describe('Budget category name'),
        monthlyLimit: z.number().positive().describe('Monthly spending limit'),
        isEssential: z.boolean().default(false).describe('Is this an essential expense?'),
      }),
      execute: async ({ category, monthlyLimit, isEssential }, { ctx }) =>
        handleCreateBudget(
          getUserId({ ctx }),
          category,
          monthlyLimit,
          isEssential,
          getFinancialStore(),
          readClock().now.toISOString(),
          logInfo
        ),
    }),
    apply503020Rule: llm.tool({
      description: getToolDescription('apply503020Rule'),
      parameters: z.object({
        monthlyIncome: z.number().positive().describe('Monthly take-home income'),
      }),
      execute: async ({ monthlyIncome }) => handleApply503020Rule(monthlyIncome),
    }),
    getActualSpending: llm.tool({
      description: getToolDescription('getActualSpending'),
      parameters: z.object({
        period: z.enum(['week', 'month', 'quarter']).default('month'),
      }),
      execute: async ({ period }, opts) => {
        const endDate = readClock().now;
        const startDate = readClock().now;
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
        return formatActualSpendingCommentary(
          formatted,
          analysis.byCategory,
          analysis.recurringExpenses.length
        );
      },
    }),
  };
}

function buildSavingsAndSubscriptionTools() {
  return {
    getSavingsGoals: llm.tool({
      description: getToolDescription('getSavingsGoals'),
      parameters: z.object({}),
      execute: async (_, { ctx }) =>
        handleGetSavingsGoals(getUserId({ ctx }), getFinancialStore(), Date.now()),
    }),

    createSavingsGoal: llm.tool({
      description: getToolDescription('createSavingsGoal'),
      parameters: z.object({
        name: z.string().describe('Name of the goal (e.g., "Emergency Fund", "Vacation")'),
        targetAmount: z.number().positive().describe('Target amount to save'),
        deadline: z.string().optional().describe('Target date (e.g., "December 2025")'),
        monthlyContribution: z.number().positive().describe('How much to save per month'),
        priority: z.enum(['high', 'medium', 'low']).default('medium').describe('Priority level'),
        isEmergencyFund: z.boolean().default(false).describe('Is this an emergency fund?'),
      }),
      execute: async (params, { ctx }) =>
        handleCreateSavingsGoal(
          getUserId({ ctx }),
          params,
          getFinancialStore(),
          Date.now(),
          new Date().toISOString(),
          logInfo
        ),
    }),

    auditSubscriptions: llm.tool({
      description: getToolDescription('auditSubscriptions'),
      parameters: z.object({}),
      execute: async (_, { ctx }) =>
        handleAuditSubscriptions(getUserId({ ctx }), getFinancialStore()),
    }),

    startSavingsChallenge: llm.tool({
      description: getToolDescription('startSavingsChallenge'),
      parameters: z.object({
        challengeType: z
          .enum(['52-week', 'no-spend', 'round-up', 'spare-change', 'weather', 'custom'])
          .describe('Type of savings challenge'),
        startingAmount: z.number().optional().describe('Starting amount for custom challenges'),
        goal: z.number().optional().describe('Goal amount'),
      }),
      execute: async ({ challengeType, goal }) => handleStartSavingsChallenge(challengeType, goal),
    }),
  };
}

function buildDebtAndCashflowTools(now: () => Date) {
  return {
    compareDebtStrategies: llm.tool({
      description: getToolDescription('compareDebtStrategies'),
      parameters: z.object({
        debts: z
          .array(
            z.object({
              name: z.string().describe('Debt name (e.g., "Chase Credit Card")'),
              balance: z.number().describe('Current balance'),
              interestRate: z.number().describe('Annual interest rate (e.g., 18 for 18%)'),
              minimumPayment: z.number().describe('Minimum monthly payment'),
            })
          )
          .describe('List of debts'),
        extraMonthlyPayment: z.number().describe('Extra money available per month beyond minimums'),
      }),
      execute: async ({ debts, extraMonthlyPayment }) =>
        handleCompareDebtStrategies(debts, extraMonthlyPayment),
    }),

    impulseSpendingCheck: llm.tool({
      description: getToolDescription('impulseSpendingCheck'),
      parameters: z.object({
        item: z.string().describe('What they want to buy'),
        cost: z.number().describe('How much it costs'),
        monthlyIncome: z.number().optional().describe('Their monthly income if known'),
      }),
      execute: async ({ item, cost, monthlyIncome }) =>
        handleImpulseSpendingCheck(item, cost, monthlyIncome),
    }),

    analyzeCashFlow: llm.tool({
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
      execute: async ({ payFrequency, payDays, majorBills }) =>
        handleAnalyzeCashFlow(payFrequency, payDays, majorBills),
    }),

    weeklyCheckIn: llm.tool({
      description: getToolDescription('weeklyCheckIn'),
      parameters: z.object({
        weekNumber: z.number().optional().describe('Week number of the year'),
      }),
      execute: async ({ weekNumber }) => handleWeeklyCheckIn(weekNumber, now()),
    }),
  };
}

function buildTriggerAndBillTools() {
  return {
    logSpendingTrigger: llm.tool({
      description: getToolDescription('logSpendingTrigger'),
      parameters: z.object({
        purchase: z.string().describe('What they bought'),
        amount: z.number().describe('How much they spent'),
        emotion: z
          .enum([
            'stressed',
            'bored',
            'sad',
            'anxious',
            'celebrating',
            'tired',
            'lonely',
            'angry',
            'happy',
            'overwhelmed',
            'other',
          ])
          .describe('How they were feeling'),
        situation: z
          .string()
          .optional()
          .describe('What was happening (e.g., "after work", "late night scrolling")'),
        regretLevel: z
          .enum(['none', 'mild', 'moderate', 'high'])
          .optional()
          .describe('Level of regret'),
      }),
      execute: async (params, { ctx }) =>
        handleLogSpendingTrigger(
          getUserId({ ctx }),
          params,
          getFinancialStore(),
          Date.now(),
          new Date().toISOString()
        ),
    }),

    getSpendingTriggerPatterns: llm.tool({
      description: getToolDescription('getSpendingTriggerPatterns'),
      parameters: z.object({}),
      execute: async (_, { ctx }) =>
        handleGetSpendingTriggerPatterns(getUserId({ ctx }), getFinancialStore()),
    }),

    getBillNegotiationScript: llm.tool({
      description: getToolDescription('getBillNegotiationScript'),
      parameters: z.object({
        billType: z
          .enum([
            'internet',
            'cable',
            'phone',
            'insurance',
            'credit-card-apr',
            'gym',
            'subscription',
            'medical',
            'rent',
            'utility',
          ])
          .describe('Type of bill to negotiate'),
        currentAmount: z.number().optional().describe('Current monthly amount'),
        competitor: z.string().optional().describe('Competitor offering (if known)'),
      }),
      execute: async ({ billType, currentAmount }) =>
        handleGetBillNegotiationScript(billType, currentAmount),
    }),
  };
}

function buildAccountAndLimitTools(readClock: () => MonthClock) {
  return {
    recommendSavingsAccounts: llm.tool({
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
      execute: async (params) => handleRecommendSavingsAccounts(params),
    }),

    setSpendingLimit: llm.tool({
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
      execute: async (params, { ctx }) =>
        handleSetSpendingLimit(
          getUserId({ ctx }),
          params,
          getFinancialStore(),
          Date.now(),
          new Date().toISOString(),
          logInfo
        ),
    }),

    checkSpendingAgainstLimits: llm.tool({
      description: getToolDescription('checkSpendingAgainstLimits'),
      parameters: z.object({
        category: z.string().optional().describe('Specific category to check, or all'),
      }),
      execute: async ({ category }, { ctx }) =>
        handleCheckSpendingAgainstLimits(
          getUserId({ ctx }),
          category,
          getFinancialStore(),
          readClock()
        ),
    }),

    logSpendingAgainstLimit: llm.tool({
      description: getToolDescription('logSpendingAgainstLimit'),
      parameters: z.object({
        category: z.string().describe('Which category'),
        amount: z.number().describe('Amount spent'),
        description: z.string().optional().describe('What it was for'),
      }),
      execute: async ({ category, amount, description }, { ctx }) =>
        handleLogSpendingAgainstLimit(
          getUserId({ ctx }),
          category,
          amount,
          description,
          getFinancialStore()
        ),
    }),
  };
}

function buildSharedBudgetTools() {
  return {
    createSharedBudget: llm.tool({
      description: getToolDescription('createSharedBudget'),
      parameters: z.object({
        budgetType: z
          .enum(['yours-mine-ours', 'fully-joint', 'proportional', 'assigned-categories'])
          .describe('Type of shared budget approach'),
        income1: z.number().optional().describe('First person income'),
        income2: z.number().optional().describe('Second person income'),
        sharedExpenses: z.number().optional().describe('Total shared monthly expenses'),
      }),
      execute: async (params) => handleCreateSharedBudget(params),
    }),

    getPartnerMoneyTalkGuide: llm.tool({
      description: getToolDescription('getPartnerMoneyTalkGuide'),
      parameters: z.object({
        topic: z
          .enum([
            'starting-the-conversation',
            'debt-disclosure',
            'spending-differences',
            'big-purchase',
            'financial-goals',
            'income-disparity',
          ])
          .describe('What they need to discuss'),
      }),
      execute: async ({ topic }) => handleGetPartnerMoneyTalkGuide(topic),
    }),
  };
}

export function createFinancialHabitsTools() {
  const readClock = (): MonthClock => {
    const now = new Date();
    return {
      now,
      dayOfMonth: now.getDate(),
      daysInMonth: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(),
    };
  };
  return {
    ...buildSpendingAndBudgetTools(readClock),
    ...buildSavingsAndSubscriptionTools(),
    ...buildDebtAndCashflowTools(() => readClock().now),
    ...buildTriggerAndBillTools(),
    ...buildAccountAndLimitTools(readClock),
    ...buildSharedBudgetTools(),
  };
}

export default createFinancialHabitsTools;

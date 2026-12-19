/**
 * Financial Habits Tools
 *
 * Composes modular financial habit tool groups (spending/budget, savings/goals,
 * debt/challenges, spending triggers/negotiation, limits/accounts, shared budgets).
 */

import { llm } from '@livekit/agents';
import {
  getFinancialStore,
  type BudgetCategoryData,
  type BudgetData,
  type SavingsGoalData,
  type SpendingLimitData,
  type SpendingTriggerData,
  type SubscriptionData,
} from '../../../services/stores/financial-store.js';
import { createDebtAndChallengesTools } from './habits/debt-and-challenges-tools.js';
import { createLimitsAccountsTools } from './habits/limits-accounts-tools.js';
import { createSavingsGoalsTools } from './habits/savings-goals-tools.js';
import { createSharedLimitsTools } from './habits/shared-limits-tools.js';
import { createSpendingBudgetTools } from './habits/spending-budget-tools.js';
import { createTriggersNegotiationTools } from './habits/triggers-negotiation-tools.js';

export type {
  BudgetCategoryData,
  BudgetData,
  SavingsGoalData,
  SpendingLimitData,
  SpendingTriggerData,
  SubscriptionData,
};

export interface FinancialHabitsDeps {
  tool: typeof llm.tool;
  getFinancialStore: typeof getFinancialStore;
  clock: () => Date;
}

export function createFinancialHabitsTools() {
  const deps: FinancialHabitsDeps = {
    tool: llm.tool,
    getFinancialStore,
    clock: () => new Date(),
  };
  return {
    ...createSpendingBudgetTools(deps),
    ...createSavingsGoalsTools(deps),
    ...createDebtAndChallengesTools(deps),
    ...createTriggersNegotiationTools(deps),
    ...createLimitsAccountsTools(deps),
    ...createSharedLimitsTools(deps),
  };
}

export default createFinancialHabitsTools;

/**
 * Pure Financial Store Domain Types (L2 Shared Kernel)
 *
 * Extracted from L1 `services/stores/financial-store.ts` so L3 financial-habits
 * modules depend on shared-kernel domain types rather than platform stores.
 *
 * @module types/financial-store-types
 */

export interface BudgetData {
  id: string;
  userId: string;
  name: string;
  monthlyLimit: number;
  spent: number;
  remaining: number;
  categories: BudgetCategoryData[];
  createdAt: string;
  updatedAt: string;
}

export interface BudgetCategoryData {
  name: string;
  limit: number;
  spent: number;
  color: string;
  isEssential: boolean;
}

export interface SavingsGoalData {
  id: string;
  userId: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline?: string;
  monthlyContribution: number;
  priority: 'high' | 'medium' | 'low';
  isEmergencyFund: boolean;
  status: 'active' | 'paused' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionData {
  id: string;
  userId: string;
  name: string;
  amount: number;
  frequency: 'weekly' | 'monthly' | 'yearly';
  category: string;
  lastCharged?: string;
  nextCharge?: string;
  isActive: boolean;
  usefulness: 'essential' | 'nice-to-have' | 'unused' | 'unknown';
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SpendingTriggerData {
  id: string;
  userId: string;
  timestamp: string;
  purchase: string;
  amount: number;
  emotion: string;
  situation: string;
  regretLevel: string;
  notes?: string;
}

export interface SpendingLimitData {
  id: string;
  userId: string;
  category: string;
  weeklyLimit?: number;
  monthlyLimit?: number;
  alertAtPercent: number;
  currentWeekSpend: number;
  currentMonthSpend: number;
  lastWeekReset: string;
  lastMonthReset: string;
  createdAt: string;
  updatedAt: string;
}

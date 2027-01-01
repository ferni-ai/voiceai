/**
 * Shared types for the Financial Prediction Service.
 *
 * @module services/finance/prediction/types
 */

export interface Bill {
  name: string;
  amount: number;
  dueDate: Date;
  frequency: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'annual';
  category: string;
  isRecurring: boolean;
  confidence: number;
}

export interface IncomeSource {
  name: string;
  amount: number;
  nextExpected: Date;
  frequency: 'weekly' | 'biweekly' | 'monthly';
  confidence: number;
}

export interface CashFlowForecast {
  currentBalance: number;
  projectedBalance: number;
  daysOut: number;
  inflows: Array<{ date: Date; amount: number; source: string }>;
  outflows: Array<{ date: Date; amount: number; description: string }>;
  warnings: CashFlowWarning[];
  projectedLow: { date: Date; balance: number };
}

export interface CashFlowWarning {
  type: 'low_balance' | 'overdraft_risk' | 'large_bill' | 'unusual_timing';
  severity: 'info' | 'warning' | 'alert';
  message: string;
  date: Date;
  amount?: number;
}

export interface SpendingAnomaly {
  type: 'spike' | 'unusual_merchant' | 'category_increase' | 'time_anomaly';
  description: string;
  amount: number;
  percentAboveNormal: number;
  category?: string;
  merchant?: string;
  date: Date;
}

export interface SubscriptionCreep {
  totalMonthly: number;
  previousMonthly: number;
  changePercent: number;
  subscriptions: Array<{
    name: string;
    amount: number;
    firstSeen: Date;
    status: 'active' | 'new' | 'cancelled';
  }>;
  newSubscriptions: Array<{ name: string; amount: number; firstSeen: Date }>;
  potentialSavings: number;
  unusedSuggestions: string[];
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: Date;
  monthlyContribution: number;
}

export interface GoalProgress {
  goal: SavingsGoal;
  percentComplete: number;
  onTrack: boolean;
  projectedCompletion: Date;
  monthlyNeeded: number;
  surplus: number; // Positive = ahead, negative = behind
  message: string;
}

export interface FinancialInsight {
  type: 'cash_flow' | 'anomaly' | 'subscription' | 'goal' | 'stress';
  severity: 'info' | 'warning' | 'alert';
  insight: string;
  suggestion?: string;
  data?: Record<string, unknown>;
}

export interface UserFinancialState {
  userId: string;
  lastSync: Date;
  bills: Bill[];
  income: IncomeSource[];
  subscriptions: SubscriptionCreep | null;
  goals: SavingsGoal[];
  baselineSpending: Record<string, number>;
  anomalies: SpendingAnomaly[];
}

export interface TransactionRecord {
  amount: number;
  date: string;
  name: string;
  merchant_name?: string;
  category?: string[];
}

export interface CategorySpendingBreakdown {
  totalSpending: number;
  byCategory: Record<string, { total: number; count: number }>;
}

/**
 * Shared Financial Profile Types
 *
 * Single source of truth for financial goal, risk tolerance, investment event,
 * and financial situation types shared between `user-profile.ts` and
 * `src/types/profile/financial.ts`.
 *
 * @module types/profile/shared-financial-types
 */

/**
 * User's risk tolerance profile
 */
export interface RiskProfile {
  tolerance: 'conservative' | 'moderate' | 'aggressive' | 'unknown';
  confidence: number; // 0-1 how confident we are in this assessment
  assessedAt: Date;
  factors: string[]; // What led to this assessment
}

/**
 * Financial goal with progress tracking
 */
export interface FinancialGoal {
  id: string;
  name: string;
  type: 'retirement' | 'education' | 'home' | 'emergency' | 'travel' | 'other';
  targetAmount?: number;
  targetDate?: Date;
  timeHorizon: 'short' | 'medium' | 'long' | 'unknown'; // <3yr, 3-10yr, >10yr
  currentProgress?: number;
  progressPercent?: number;
  status: 'planning' | 'active' | 'on_track' | 'behind' | 'achieved' | 'abandoned';
  priority: 'high' | 'medium' | 'low';
  createdAt: Date;
  updatedAt: Date;
  milestones?: Array<{ date: Date; note: string }>;
  jackNotes?: string; // Jack's observations about this goal
}

/**
 * Investment-related event mentioned by user
 */
export interface InvestmentEvent {
  id: string;
  timestamp: Date;
  type:
    | 'started_investing'
    | 'major_contribution'
    | 'withdrawal'
    | 'rebalance'
    | 'market_concern'
    | 'goal_reached'
    | 'strategy_change'
    | 'question_asked';
  description: string;
  emotionalContext?: string;
  outcome?: string;
}

/**
 * Primary financial concern of the user
 */
export type PrimaryConcern =
  | 'retirement'
  | 'savings'
  | 'debt'
  | 'education'
  | 'market_volatility'
  | 'inflation'
  | 'job_security'
  | 'healthcare'
  | 'legacy'
  | 'general'
  | 'none';

/**
 * Investment account types
 */
interface InvestmentAccount {
  type: '401k' | 'IRA' | 'Roth IRA' | 'Brokerage' | 'HSA' | 'Other';
  hasAccount: boolean;
}

/**
 * User's current financial situation
 */
export interface FinancialSituation {
  hasEmergencyFund: boolean;
  hasDebt: boolean;
  debtTypes?: string[];
  investmentAccounts: InvestmentAccount[];
  monthlyIncome?: number;
  monthlyExpenses?: number;
}

/**
 * Financial Profile Aggregate
 *
 * User's financial context, goals, and journey.
 * Separate from identity for clean domain separation.
 */

// ============================================================================
// TYPES
// ============================================================================

import type {
  FinancialGoal,
  FinancialSituation,
  InvestmentEvent,
  PrimaryConcern,
  RiskProfile,
} from './shared-financial-types.js';
export type InvestmentAccount = FinancialSituation['investmentAccounts'][number];
export type { FinancialGoal, FinancialSituation, InvestmentEvent, PrimaryConcern, RiskProfile };

// ============================================================================
// FINANCIAL PROFILE
// ============================================================================

/**
 * Complete financial profile
 */
export interface FinancialProfile {
  riskProfile: RiskProfile;
  goals: FinancialGoal[];
  primaryConcerns: PrimaryConcern[];
  investmentEvents: InvestmentEvent[];
  hasInvestments: boolean;
  investmentExperience: 'beginner' | 'intermediate' | 'experienced' | 'unknown';
  financialSituation?: FinancialSituation;
  financialAnxietyTriggers?: string[];
}

// ============================================================================
// FACTORY
// ============================================================================

/**
 * Create default financial profile
 */
export function createFinancialProfile(): FinancialProfile {
  const now = new Date();
  return {
    riskProfile: {
      tolerance: 'unknown',
      confidence: 0,
      assessedAt: now,
      factors: [],
    },
    goals: [],
    primaryConcerns: [],
    investmentEvents: [],
    hasInvestments: false,
    investmentExperience: 'unknown',
    financialAnxietyTriggers: [],
  };
}

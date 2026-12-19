/**
 * Finance Domain Tools
 *
 * Tools for banking, budgeting, spending analysis, and financial calculations.
 * This domain wraps existing tools in registry-compatible definitions.
 *
 * DOMAIN: finance
 * TOOLS:
 *   Banking (Plaid): checkBankLinkStatus, linkBankAccount, getAccountBalances, getTransactions
 *   Spending: getSpendingAnalysis, checkFinancialHealth, getCategorizedSpending
 *   Calculators: calculateCompoundGrowth, calculateRetirementProjection, calculateFeeImpact
 *   Personal Finance: calculateDebtPayoff, calculateHomeAffordability, calculate5030Budget
 */

import { z } from 'zod';
import { createDomainExport } from '../../registry/loader.js';
import type { ToolDefinition, ToolContext, ExternalService } from '../../registry/types.js';

// Import tool creators (now co-located in finance domain)
import { createPlaidTools } from './plaid.js';
import { createPersonalFinanceTools } from './personal-finance.js';
import { createCalculatorTools } from './calculators.js';

// ============================================================================
// LEGACY TOOL WRAPPER
// ============================================================================

function wrapLegacyTool(
  id: string,
  name: string,
  description: string,
  legacyTool: unknown,
  options?: {
    tags?: string[];
    requiredServices?: ExternalService[];
  }
): ToolDefinition {
  return {
    id,
    name,
    description,
    domain: 'finance',
    tags: ['finance', ...(options?.tags || [])],
    requiredServices: options?.requiredServices,
    create: (_ctx: ToolContext) => legacyTool,
  };
}

function unwrapOptional(schema: z.ZodTypeAny): z.ZodTypeAny {
  let cur: z.ZodTypeAny = schema;
  while (cur instanceof z.ZodOptional || cur instanceof z.ZodDefault) {
    cur = (cur as z.ZodOptional<z.ZodTypeAny> | z.ZodDefault<z.ZodTypeAny>)._def.innerType;
  }
  return cur;
}

function mergeFieldSchema(existing: z.ZodTypeAny, incoming: z.ZodTypeAny): z.ZodTypeAny {
  const a = unwrapOptional(existing);
  const b = unwrapOptional(incoming);
  if (a instanceof z.ZodEnum && b instanceof z.ZodEnum) {
    const merged = [...new Set([...(a.options as string[]), ...(b.options as string[])])];
    if (merged.length > 0) {
      return z.enum(merged as [string, ...string[]]).optional();
    }
  }
  if (a instanceof z.ZodString || b instanceof z.ZodString) {
    return z.string().optional();
  }
  return existing;
}

function buildMergedParameters(
  modeKey: 'action' | 'mode' | 'topic',
  routes: Readonly<Record<string, unknown>>
): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const modeKeys = Object.keys(routes);
  const shape: Record<string, z.ZodTypeAny> = {
    [modeKey]: z
      .enum(modeKeys as [string, ...string[]])
      .optional()
      .describe(`Operation ${modeKey}: ${modeKeys.map((k) => `"${k}"`).join(', ')}`),
  };
  for (const routed of Object.values(routes)) {
    const params = (routed as { parameters?: unknown } | null)?.parameters;
    if (!(params instanceof z.ZodObject)) continue;
    const subShape = params.shape as Record<string, z.ZodTypeAny>;
    for (const [key, fieldSchema] of Object.entries(subShape)) {
      if (key === modeKey) continue;
      shape[key] =
        key in shape ? mergeFieldSchema(shape[key], fieldSchema) : fieldSchema.optional();
    }
  }
  return z.object(shape);
}

function wrapMultiModeLegacyTool(
  id: string,
  name: string,
  description: string,
  defaultTool: unknown,
  modeKey: 'action' | 'mode' | 'topic',
  routes: Readonly<Record<string, unknown>>,
  options?: {
    tags?: string[];
    requiredServices?: ExternalService[];
  }
): ToolDefinition {
  const parameters = buildMergedParameters(modeKey, routes);
  return {
    id,
    name,
    description,
    domain: 'finance',
    tags: ['finance', ...(options?.tags || [])],
    requiredServices: options?.requiredServices,
    create: (_ctx: ToolContext) => ({
      ...(defaultTool as Record<string, unknown>),
      description,
      parameters,
      execute: async (params: Record<string, unknown>, opts?: unknown) => {
        const rawMode =
          typeof params?.[modeKey] === 'string' ? params[modeKey].trim().toLowerCase() : '';
        const target = (routes[rawMode] ?? defaultTool) as {
          parameters?: z.ZodTypeAny;
          execute?: (p: Record<string, unknown>, o?: unknown) => Promise<unknown>;
        };
        if (typeof target?.execute !== 'function') {
          throw new Error(`${id}: missing executor for ${modeKey}=${rawMode || 'default'}`);
        }
        let nextParams = params ?? {};
        if (target.parameters instanceof z.ZodType) {
          const parsed = target.parameters.safeParse(nextParams);
          if (!parsed.success) {
            const missing = parsed.error.issues
              .map((issue) => issue.path.join('.') || issue.message)
              .join(', ');
            return `I need a bit more detail (${missing}) before I can run that calculation.`;
          }
          nextParams = parsed.data as Record<string, unknown>;
        }
        return target.execute(nextParams, opts);
      },
    }),
  };
}

// ============================================================================
// PLAID / BANKING TOOLS (Consolidated: 7 → 3 essential tools, full mode dispatch)
// ============================================================================

function getBankingToolDefinitions(): ToolDefinition[] {
  const legacyTools = createPlaidTools();

  return [
    wrapMultiModeLegacyTool(
      'bankAccount',
      'Bank Account',
      'Manage bank account connection: link a new bank account via Plaid, check link status, or unlink an existing account. Actions: "link", "status", or "unlink". Required for spending analysis and balance checking.',
      legacyTools.linkBankAccount,
      'action',
      {
        link: legacyTools.linkBankAccount,
        status: legacyTools.checkBankLinkStatus,
        unlink: legacyTools.unlinkBankAccount,
      },
      {
        tags: ['banking', 'plaid', 'setup', 'status', 'link', 'unlink'],
        requiredServices: ['plaid'],
      }
    ),
    wrapMultiModeLegacyTool(
      'bankData',
      'Bank Data',
      'Get financial data from linked accounts: account balances, recent transactions, or spending analysis by category. Actions: "balances", "transactions", or "spending". Requires linked bank account.',
      legacyTools.getAccountBalances,
      'action',
      {
        balances: legacyTools.getAccountBalances,
        transactions: legacyTools.getRecentTransactions,
        spending: legacyTools.getSpendingAnalysis,
      },
      {
        tags: ['banking', 'balances', 'transactions', 'spending', 'analysis'],
        requiredServices: ['plaid'],
      }
    ),
    wrapLegacyTool(
      'financialHealth',
      'Financial Health',
      'Get a comprehensive financial health assessment based on linked account data. Shows savings rate, spending patterns, debt-to-income, and personalized recommendations.',
      legacyTools.checkFinancialHealth,
      { tags: ['banking', 'health', 'assessment', 'recommendations'], requiredServices: ['plaid'] }
    ),
  ];
}

// ============================================================================
// CALCULATOR TOOLS (Consolidated: 8 → 3 essential tools, full mode dispatch)
// ============================================================================

function getCalculatorToolDefinitions(): ToolDefinition[] {
  const legacyTools = createCalculatorTools();
  const pfTools = createPersonalFinanceTools();

  return [
    wrapMultiModeLegacyTool(
      'investmentCalc',
      'Investment Calculator',
      'Calculate investment growth, fee impact, or retirement projections. Modes: "growth" (compound interest over time), "fees" (how fees reduce returns), or "retirement" (project retirement savings). Uses Rule of 72 for quick estimates.',
      legacyTools.calculateCompoundGrowth,
      'mode',
      {
        growth: legacyTools.calculateCompoundGrowth,
        fees: legacyTools.calculateFeeImpact,
        retirement: legacyTools.calculateRetirementProjection,
      },
      { tags: ['calculators', 'investing', 'compound', 'fees', 'retirement'] }
    ),
    wrapMultiModeLegacyTool(
      'housingCalc',
      'Housing Calculator',
      'Calculate mortgage payments, total interest, or home affordability. Modes: "mortgage" (monthly payment and total cost), "affordability" (how much house you can afford based on income). Includes down payment scenarios.',
      legacyTools.calculateMortgage,
      'mode',
      {
        mortgage: legacyTools.calculateMortgage,
        affordability: pfTools.calculateHomeAffordability,
      },
      { tags: ['calculators', 'mortgage', 'housing', 'affordability'] }
    ),
    wrapMultiModeLegacyTool(
      'savingsCalc',
      'Savings Calculator',
      'Calculate emergency fund target, savings rate, or time to reach goals. Modes: "emergency" (3-6 month fund target), "rate" (what % of income you\'re saving), or "double" (years to double money at given rate).',
      legacyTools.calculateEmergencyFund,
      'mode',
      {
        emergency: legacyTools.calculateEmergencyFund,
        rate: legacyTools.calculateSavingsRate,
        double: legacyTools.calculateYearsToDouble,
      },
      { tags: ['calculators', 'savings', 'emergency', 'rate'] }
    ),
  ];
}

// ============================================================================
// PERSONAL FINANCE TOOLS (Consolidated: 7 → 3 essential tools, full mode dispatch)
// ============================================================================

function getPersonalFinanceToolDefinitions(): ToolDefinition[] {
  const legacyTools = createPersonalFinanceTools();
  const calcTools = createCalculatorTools();

  return [
    wrapLegacyTool(
      'debtPayoff',
      'Debt Payoff Planner',
      'Calculate debt payoff timeline, total interest, and strategies. Supports: snowball method (smallest first), avalanche method (highest interest first), or custom. Shows monthly payment needed and payoff date.',
      legacyTools.calculateDebtPayoff,
      { tags: ['debt', 'payoff', 'snowball', 'avalanche', 'planning'] }
    ),
    wrapMultiModeLegacyTool(
      'budgetPlanner',
      'Budget Planner',
      'Create a budget using the 50/30/20 rule (needs/wants/savings), or explore what financial security might look like for you. Modes: "budget" (allocate income) or "security" (explore your personal financial freedom target).',
      legacyTools.calculate5030Budget,
      'mode',
      {
        budget: legacyTools.calculate5030Budget,
        security: legacyTools.calculateFIRENumber,
      },
      { tags: ['budget', '50-30-20', 'security', 'freedom', 'planning'] }
    ),
    wrapMultiModeLegacyTool(
      'financeEducation',
      'Finance Education',
      'Explain financial concepts in plain language. Topics: banking (APY, overdraft, etc.), mortgage (PMI, points, ARM vs fixed), retirement accounts (401k vs IRA, Roth vs Traditional), or investing (diversification, index funds, etc.).',
      legacyTools.explainBankingConcepts,
      'topic',
      {
        banking: legacyTools.explainBankingConcepts,
        mortgage: legacyTools.explainMortgageConcepts,
        retirement: legacyTools.explainRetirementAccounts,
        investing: calcTools.explainPrinciple,
      },
      { tags: ['education', 'concepts', 'banking', 'mortgage', 'retirement'] }
    ),
  ];
}

// ============================================================================
// DOMAIN TOOLS COLLECTION
// ============================================================================

const financeTools: ToolDefinition[] = [
  ...getBankingToolDefinitions(),
  ...getCalculatorToolDefinitions(),
  ...getPersonalFinanceToolDefinitions(),
];

// ============================================================================
// EXPORTS
// ============================================================================

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'finance',
  financeTools
);

export {
  getBankingToolDefinitions,
  getCalculatorToolDefinitions,
  getPersonalFinanceToolDefinitions,
};

export default getToolDefinitions;
export { createMarketDataTools } from './market-data.js';

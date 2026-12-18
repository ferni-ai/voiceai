/**
 * Quant Tools for Peter John
 *
 * Three domains of quantitative analysis:
 * 1. MARKET QUANT - Technical indicators, risk metrics, sector analysis
 * 2. PERSONAL FINANCE QUANT - Net worth, savings rate, retirement readiness
 * 3. COACHING QUANT - Behavioral scoring, decision quality, peer benchmarking
 *
 * Mathematical calculators and report formatters live in sibling `quant/*.ts`
 * modules; this module owns LiveKit `llm.tool` registration and persistence
 * wiring.
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import {
  BEHAVIOR_EVENT_MESSAGES,
  formatBehavioralScoreReport,
  formatPeerComparisonReport,
} from './quant/behavioral-math.js';
import {
  buildRiskAnalysisReport,
  fetchHistoricalPrices,
  formatTechnicalIndicatorsReport,
} from './quant/market-math.js';
import {
  formatAddedHoldingReport,
  formatFIREProgressReport,
  formatPortfolioReport,
  formatSavedProfileReport,
  getUserIdFromContext,
} from './quant/persistent-formatters.js';
import {
  formatFIREReport,
  formatRetirementReadinessReport,
  formatSavingsRateReport,
} from './quant/personal-finance-math.js';

const log = getLogger();

export function createQuantTools() {
  return {
    technicalIndicators: llm.tool({
      description:
        'Calculate technical indicators for any stock: RSI (overbought/oversold), MACD (momentum), moving averages (trend), Bollinger Bands (volatility). Great for timing analysis.',
      parameters: z.object({
        symbol: z.string().describe('Stock ticker symbol'),
        indicators: z
          .array(z.enum(['rsi', 'macd', 'sma', 'bollinger', 'all']))
          .optional()
          .describe('Which indicators to calculate (default: all)'),
      }),
      execute: async ({ symbol, indicators = ['all'] }) => {
        log.info({ symbol, indicators }, 'Calculating technical indicators');

        const prices = await fetchHistoricalPrices(symbol.toUpperCase(), 100);
        if (prices.length < 26) {
          return `I need more historical data for ${symbol} to calculate technical indicators. This might be a newer stock or ETF.`;
        }

        return formatTechnicalIndicatorsReport(symbol, prices, indicators);
      },
    }),

    riskAnalysis: llm.tool({
      description:
        'Calculate risk metrics for stocks: Beta (market sensitivity), Sharpe Ratio (risk-adjusted returns), Volatility, Max Drawdown, and Value at Risk (VaR). Essential for understanding risk.',
      parameters: z.object({
        symbols: z.array(z.string()).describe('Stock ticker symbols to analyze'),
      }),
      execute: async ({ symbols }) => {
        log.info({ symbols }, 'Calculating risk metrics');
        return buildRiskAnalysisReport(symbols);
      },
    }),

    analyzeSavingsRate: llm.tool({
      description:
        "Calculate and analyze your savings rate. Shows where you stand, how much you're saving annually, and personalized advice to improve.",
      parameters: z.object({
        monthlyIncome: z.number().describe('Total monthly take-home income'),
        monthlyExpenses: z
          .number()
          .describe('Total monthly expenses (including bills, food, entertainment)'),
      }),
      execute: async ({ monthlyIncome, monthlyExpenses }) => {
        log.info({ monthlyIncome, monthlyExpenses }, 'Analyzing savings rate');
        return formatSavingsRateReport(monthlyIncome, monthlyExpenses);
      },
    }),

    calculateFIRE: llm.tool({
      description:
        'Calculate your Financial Independence number - how much you need to retire early. Shows regular FIRE, Lean FIRE, Fat FIRE, and Coast FIRE numbers.',
      parameters: z.object({
        annualExpenses: z.number().describe('Your current annual expenses'),
        withdrawalRate: z.number().optional().describe('Safe withdrawal rate (default 4%)'),
      }),
      execute: async ({ annualExpenses, withdrawalRate = 4 }) => {
        log.info({ annualExpenses, withdrawalRate }, 'Calculating FIRE number');
        return formatFIREReport(annualExpenses, withdrawalRate);
      },
    }),

    retirementReadiness: llm.tool({
      description:
        'Calculate your retirement readiness score. Projects your savings at retirement, estimates years of retirement income, and gives personalized recommendations.',
      parameters: z.object({
        currentAge: z.number().describe('Your current age'),
        targetRetirementAge: z.number().describe('When you want to retire'),
        currentSavings: z.number().describe('Total retirement savings (401k, IRA, investments)'),
        monthlyContribution: z.number().describe('How much you save per month for retirement'),
        monthlyExpenses: z.number().describe('Your expected monthly expenses in retirement'),
        expectedReturn: z.number().optional().describe('Expected annual return (default 7%)'),
      }),
      execute: async ({
        currentAge,
        targetRetirementAge,
        currentSavings,
        monthlyContribution,
        monthlyExpenses,
        expectedReturn = 7,
      }) => {
        log.info(
          { currentAge, targetRetirementAge, currentSavings },
          'Calculating retirement readiness'
        );
        return formatRetirementReadinessReport({
          currentAge,
          targetRetirementAge,
          currentSavings,
          monthlyContribution,
          monthlyExpenses,
          expectedReturn,
        });
      },
    }),

    behavioralScore: llm.tool({
      description:
        'Analyze your financial behavior patterns. Scores emotional control, discipline, and patience. Identifies strengths and areas for improvement.',
      parameters: z.object({
        panicSells: z.number().describe("Times you've sold investments during market drops"),
        timingAttempts: z.number().describe("Times you've tried to time the market"),
        impulsePurchases: z.number().describe('Unplanned large purchases in past year'),
        budgetAdherence: z
          .number()
          .min(0)
          .max(100)
          .describe('How well you stick to budget (0-100)'),
        savingsConsistency: z
          .number()
          .min(0)
          .max(100)
          .describe('How consistently you save (0-100)'),
        debtPaymentConsistency: z
          .number()
          .min(0)
          .max(100)
          .describe('How consistently you pay debt (0-100)'),
      }),
      execute: async (behavior) => {
        log.info('Calculating behavioral score');
        return formatBehavioralScoreReport(behavior);
      },
    }),

    peerComparison: llm.tool({
      description:
        'See how you compare to others in your age group. Shows percentiles for savings rate, net worth, debt management, and emergency fund.',
      parameters: z.object({
        ageGroup: z.enum(['20s', '30s', '40s', '50s', '60s']).describe('Your age group'),
        savingsRate: z.number().describe('Your savings rate as percentage'),
        netWorth: z.number().describe('Your net worth (assets minus debts)'),
        debtToIncome: z.number().describe('Your debt-to-income ratio (e.g., 0.5 = 50%)'),
        emergencyFundMonths: z.number().describe('Months of expenses in emergency fund'),
      }),
      execute: async ({ ageGroup, savingsRate, netWorth, debtToIncome, emergencyFundMonths }) => {
        log.info({ ageGroup }, 'Calculating peer comparison');
        return formatPeerComparisonReport(
          { savingsRate, netWorth, debtToIncome, emergencyFundMonths },
          ageGroup
        );
      },
    }),
  };
}

/**
 * Create tools that integrate with Firestore persistence.
 * These require userId from context.
 */
export function createPersistentQuantTools() {
  return {
    saveFinancialProfile: llm.tool({
      description:
        'Save or update your financial profile. Stores income, expenses, age, retirement goals, and risk tolerance for personalized analysis.',
      parameters: z.object({
        monthlyIncome: z.number().describe('Your monthly income'),
        monthlyExpenses: z.number().describe('Your monthly expenses'),
        currentAge: z.number().describe('Your current age'),
        targetRetirementAge: z.number().describe('When you want to retire'),
        currentRetirementSavings: z.number().describe('Current retirement savings'),
        riskTolerance: z
          .enum(['conservative', 'moderate', 'aggressive'])
          .describe('Your risk tolerance'),
      }),
      execute: async (
        {
          monthlyIncome,
          monthlyExpenses,
          currentAge,
          targetRetirementAge,
          currentRetirementSavings,
          riskTolerance,
        },
        { ctx }
      ) => {
        const userId = getUserIdFromContext(ctx);
        if (!userId) return 'I need to know who you are to save your profile. Please try again.';

        const { getQuantFirestore } = await import('./quant-firestore.js');
        const firestore = getQuantFirestore();

        await firestore.saveFinancialProfile({
          userId,
          monthlyIncome,
          monthlyExpenses,
          monthlyDebtPayments: 0,
          emergencyFundMonths: 0,
          retirementContribution: 0,
          currentAge,
          targetRetirementAge,
          currentRetirementSavings,
          riskTolerance,
          createdAt: new Date(),
          updatedAt: new Date(),
        });

        return formatSavedProfileReport({
          monthlyIncome,
          monthlyExpenses,
          currentAge,
          targetRetirementAge,
          currentRetirementSavings,
          riskTolerance,
        });
      },
    }),

    addToPortfolio: llm.tool({
      description: 'Add a stock or fund holding to your tracked portfolio.',
      parameters: z.object({
        symbol: z.string().describe('Stock/fund ticker symbol (e.g., AAPL, VTI)'),
        shares: z.number().describe('Number of shares'),
        costBasis: z.number().describe('Total cost basis (what you paid)'),
        accountType: z
          .enum(['taxable', 'ira', '401k', 'roth', 'other'])
          .describe('Type of account'),
      }),
      execute: async ({ symbol, shares, costBasis, accountType }, { ctx }) => {
        const userId = getUserIdFromContext(ctx);
        if (!userId) return 'I need to know who you are to track your portfolio.';

        const { getQuantFirestore } = await import('./quant-firestore.js');
        const firestore = getQuantFirestore();

        await firestore.addHolding(userId, {
          symbol: symbol.toUpperCase(),
          shares,
          costBasis,
          purchaseDate: new Date(),
          accountType,
        });

        return formatAddedHoldingReport({ symbol, shares, costBasis, accountType });
      },
    }),

    viewPortfolio: llm.tool({
      description: 'View your tracked portfolio holdings.',
      parameters: z.object({}),
      execute: async (_params, { ctx }) => {
        const userId = getUserIdFromContext(ctx);
        if (!userId) return 'I need to know who you are to show your portfolio.';

        const { getQuantFirestore } = await import('./quant-firestore.js');
        const firestore = getQuantFirestore();

        const portfolio = await firestore.loadPortfolio(userId);
        if (!portfolio || portfolio.holdings.length === 0) {
          return "You haven't added any holdings yet. Use addToPortfolio to start tracking your investments!";
        }

        return formatPortfolioReport(portfolio.holdings);
      },
    }),

    getDailyFinancialBriefing: llm.tool({
      description:
        'Get your personalized daily financial briefing with market updates, portfolio insights, and action items.',
      parameters: z.object({}),
      execute: async (_params, { ctx }) => {
        const userId = getUserIdFromContext(ctx);
        if (!userId) return 'I need to know who you are to generate your briefing.';

        const { generateDailyBriefing, formatBriefingForSpeech } =
          await import('./proactive-quant-insights.js');

        const briefing = await generateDailyBriefing(userId);
        return formatBriefingForSpeech(briefing);
      },
    }),

    recordBehavior: llm.tool({
      description:
        'Record a financial behavior for tracking. Use this when you notice yourself making emotional or impulsive financial decisions.',
      parameters: z.object({
        type: z
          .enum(['panicSell', 'timingAttempt', 'impulsePurchase'])
          .describe('Type of behavior'),
        description: z.string().describe('What happened'),
        amount: z.number().optional().describe('Amount involved if applicable'),
      }),
      execute: async ({ type, description, amount }, { ctx }) => {
        const userId = getUserIdFromContext(ctx);
        if (!userId) return 'I need to know who you are to track this.';

        const { getQuantFirestore } = await import('./quant-firestore.js');
        const firestore = getQuantFirestore();

        await firestore.recordBehaviorEvent(userId, type, { description, amount });
        return BEHAVIOR_EVENT_MESSAGES[type].join('\n');
      },
    }),

    recordFIREProgress: llm.tool({
      description: 'Record your current FIRE progress for tracking over time.',
      parameters: z.object({
        netWorth: z.number().describe('Your current total net worth'),
        monthlyPassiveIncome: z.number().optional().describe('Monthly passive income if any'),
      }),
      execute: async ({ netWorth, monthlyPassiveIncome = 0 }, { ctx }) => {
        const userId = getUserIdFromContext(ctx);
        if (!userId) return 'I need to know who you are to track your progress.';

        const quantFirestoreModule = await import('./quant-firestore.js');
        const firestore = quantFirestoreModule.getQuantFirestore();

        const profile = await firestore.loadFinancialProfile(userId);
        if (!profile) {
          return 'Please save your financial profile first so I can calculate your FIRE progress!';
        }

        const annualExpenses = profile.monthlyExpenses * 12;
        const fireNumber = annualExpenses * 25;
        const percentToFire = (netWorth / fireNumber) * 100;
        const savingsRate =
          ((profile.monthlyIncome - profile.monthlyExpenses) / profile.monthlyIncome) * 100;

        let projectedFireDate: Date | null = null;
        if (percentToFire < 100 && savingsRate > 0) {
          const monthlyNet = profile.monthlyIncome - profile.monthlyExpenses;
          const remaining = fireNumber - netWorth;
          const monthsToFire = remaining / (monthlyNet * 1.005);
          projectedFireDate = new Date(Date.now() + monthsToFire * 30 * 24 * 60 * 60 * 1000);
        }

        await firestore.saveFIRESnapshot(userId, {
          date: new Date(),
          netWorth,
          fireNumber,
          percentToFire,
          projectedFireDate,
          savingsRate,
          monthlyPassiveIncome,
        });

        const previousSnapshot = await firestore.getLatestFIRESnapshot(userId);
        return formatFIREProgressReport({
          netWorth,
          fireNumber,
          percentToFire,
          savingsRate,
          projectedFireDate,
          previousPercentToFire: previousSnapshot?.percentToFire,
        });
      },
    }),
  };
}

export default createQuantTools;

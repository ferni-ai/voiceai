/**
 * Wisdom Tools
 *
 * Domain: Quotes, financial history, research-backed insights.
 * Single responsibility: index-investing wisdom and published fund-industry research.
 *
 * Quotes and research datasets live in `./data/` submodules (`quotes-and-history.ts`,
 * `core-research.ts`, `market-research.ts`).
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { CORE_RESEARCH, type ResearchInsight } from './data/core-research.js';
import { MARKET_RESEARCH } from './data/market-research.js';
import {
  BOGLE_QUOTES,
  FINANCIAL_HISTORY,
  GENERIC_HISTORY,
  LIFE_WISDOM,
  WISDOM_QUOTES,
} from './data/quotes-and-history.js';

const VANGUARD_RESEARCH: ResearchInsight[] = [...CORE_RESEARCH, ...MARKET_RESEARCH];

const RESEARCH_CATEGORY_TOPICS: Record<
  'costs' | 'behavior' | 'allocation' | 'retirement' | 'taxes',
  string[]
> = {
  costs: ['cost_compounding', 'expense_ratio_impact', 'fund_survival', 'active_fund_failure'],
  behavior: [
    'behavioral_coaching',
    'behavior_gap',
    'market_timing_failure',
    'panic_selling_cost',
    'loss_aversion',
    'recency_bias',
    'overconfidence',
  ],
  allocation: [
    'asset_allocation_importance',
    'international_diversification',
    'bond_allocation',
    'diversification_math',
    'bond_duration',
  ],
  retirement: [
    'safe_withdrawal_rate',
    'sequence_of_returns_risk',
    'retirement_spending',
    'retirement_income',
    'savings_rate',
  ],
  taxes: ['tax_loss_harvesting', 'asset_location'],
};

const CRASH_PERSPECTIVES: Record<string, string> = {
  '1929':
    "The 1929 crash saw stocks fall 89%. But if you'd invested $100 at the peak and held, you'd have had $100,000 by 1990. Time heals all market wounds.",
  '1987':
    "Black Monday in 1987—the market dropped 22% in a single day. Within two years, it was at new highs. The lesson? Don't panic.",
  '2000':
    'The dot-com crash wiped out 78% of the NASDAQ. But boring index funds only fell 49%, and recovered years faster.',
  '2008':
    "2008 was the worst since 1929. The S&P fell 57%. Yet by 2013, patient investors were whole again. And by 2024, they'd tripled their money.",
  '2020':
    "March 2020—the fastest crash in history. 34% down in 23 days. But if you'd panicked and sold, you'd have missed the fastest recovery in history too.",
  '2022':
    '2022 was painful—stocks and bonds both fell. Rare and unpleasant. But those who stayed invested saw recovery begin by mid-2023. Patience pays.',
};

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)] as T;
}

/** Get a random index-investing quote. */
export function getBogleQuote(): string {
  const quote = pickRandom(BOGLE_QUOTES);
  return `An investing legend once put it this way: "${quote}"`;
}

/** Get a wisdom quote (index-investing or other legends). */
export function getWisdomQuote(): string {
  if (Math.random() < 0.7) {
    return getBogleQuote();
  }
  const wisdom = pickRandom(WISDOM_QUOTES);
  return `${wisdom.author} once said: "${wisdom.quote}" Wise words.`;
}

/** Get research-backed insight on a topic. */
export function getResearchInsight(topic?: string): string {
  if (topic !== undefined && topic.length > 0) {
    const insight = VANGUARD_RESEARCH.find((r) => r.topic === topic);
    if (insight !== undefined) {
      return insight.jackSays;
    }
  }
  return pickRandom(VANGUARD_RESEARCH).jackSays;
}

/** Get research insight for a specific category. */
export function getResearchByCategory(
  category: 'costs' | 'behavior' | 'allocation' | 'retirement' | 'taxes'
): string {
  const topics = RESEARCH_CATEGORY_TOPICS[category];
  if (topics.length > 0) {
    return getResearchInsight(pickRandom(topics));
  }
  return getResearchInsight();
}

/** Get life wisdom (non-financial). */
export function getLifeWisdom(): string {
  return pickRandom(LIFE_WISDOM).wisdom;
}

/** Get this day in financial history. */
export function getThisDayInHistory(): string {
  const now = new Date();
  const key = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const events = FINANCIAL_HISTORY[key];
  if (events !== undefined && events.length > 0) {
    return pickRandom(events);
  }
  return pickRandom(GENERIC_HISTORY);
}

/** Get market crash perspective. */
export function getCrashPerspective(crashName?: string): string {
  if (crashName !== undefined) {
    const matched = CRASH_PERSPECTIVES[crashName];
    if (matched !== undefined) return matched;
  }
  const keys = Object.keys(CRASH_PERSPECTIVES);
  return CRASH_PERSPECTIVES[pickRandom(keys)] ?? CRASH_PERSPECTIVES['2008'] ?? '';
}

/** Get cost impact explanation. */
export function getCostImpact(amount: number, years: number, feePercent: number): string {
  const indexFee = 0.03;
  const returnRate = 0.07;
  const indexGrowth = amount * Math.pow(1 + returnRate - indexFee / 100, years);
  const highFeeGrowth = amount * Math.pow(1 + returnRate - feePercent / 100, years);
  const difference = indexGrowth - highFeeGrowth;
  return `Let me show you the math. $${amount.toLocaleString()} over ${years} years: at a ${feePercent}% fee, you'd end up with about $${Math.round(highFeeGrowth).toLocaleString()}. At a 0.03% index fund fee? About $${Math.round(indexGrowth).toLocaleString()}. That's $${Math.round(difference).toLocaleString()} more in your pocket. Same market returns, different destination.`;
}

function makeNoArgWisdomTool(
  description: string,
  logMsg: string,
  getter: () => string
): ReturnType<typeof llm.tool> {
  return llm.tool({
    description,
    parameters: z.object({}),
    execute: async () => {
      getLogger().info(logMsg);
      const value = await Promise.resolve(getter());
      return value;
    },
  });
}

export function createWisdomTools(): Record<string, ReturnType<typeof llm.tool>> {
  return {
    getWisdomQuote: makeNoArgWisdomTool(
      getToolDescription('getWisdomQuote'),
      'Getting wisdom quote',
      getWisdomQuote
    ),
    getBogleQuote: makeNoArgWisdomTool(
      getToolDescription('getBogleQuote'),
      'Getting index-investing quote',
      getBogleQuote
    ),
    getResearchInsight: llm.tool({
      description: getToolDescription('getResearchInsight'),
      parameters: z.object({
        category: z
          .enum(['costs', 'behavior', 'allocation', 'retirement', 'taxes'])
          .optional()
          .describe('Category of research insight, or omit for random'),
      }),
      execute: async ({ category }) => {
        getLogger().info(`Getting research insight: ${category ?? 'random'}`);
        const value = await Promise.resolve(
          category !== undefined ? getResearchByCategory(category) : getResearchInsight()
        );
        return value;
      },
    }),
    getLifeWisdom: makeNoArgWisdomTool(
      'Get wisdom about life beyond money—family, mortality, character, meaning. Use for deeper conversations.',
      'Getting life wisdom',
      getLifeWisdom
    ),
    getThisDayInHistory: makeNoArgWisdomTool(
      'Get interesting financial history for today—market crashes, milestones, anniversaries. Great for adding context.',
      'Getting this day in history',
      getThisDayInHistory
    ),
    getCrashPerspective: llm.tool({
      description: getToolDescription('getLifeWisdom'),
      parameters: z.object({
        crash: z
          .enum(['1929', '1987', '2000', '2008', '2020', '2022'])
          .optional()
          .describe('Which crash to discuss, or omit for a random one'),
      }),
      execute: async ({ crash }) => {
        getLogger().info(`Getting crash perspective: ${crash ?? 'random'}`);
        const value = await Promise.resolve(getCrashPerspective(crash));
        return value;
      },
    }),
    getCostImpact: llm.tool({
      description: getToolDescription('getThisDayInHistory'),
      parameters: z.object({
        amount: z.number().describe('Initial investment amount'),
        years: z.number().describe('Investment time horizon in years'),
        feePercent: z.number().describe('The higher fee percentage to compare against index funds'),
      }),
      execute: async ({ amount, years, feePercent }) => {
        getLogger().info(
          `Calculating cost impact: $${amount} over ${years} years at ${feePercent}%`
        );
        const value = await Promise.resolve(getCostImpact(amount, years, feePercent));
        return value;
      },
    }),
  };
}

export default createWisdomTools;

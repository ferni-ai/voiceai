/**
 * Insights & Analysis Tools
 *
 * Cross-domain analysis capabilities: synthesizes spending, habit, and goal
 * signals from the financial store and delegates pure correlation/report
 * rendering to focused helper modules under `./insights/`.
 *
 * NOTE: For new code, use `tools/domains/research/index.ts` instead.
 */

import { llm } from '@livekit/agents';
import { z } from 'zod';
import { getFinancialStore } from '../../../services/stores/financial-store.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { getLogger, getUserId } from '../../utils/tool-helpers.js';
import {
  formatBehavioralBiasAnalysis,
  formatBehavioralInsight,
  formatInsightBriefing,
  formatLeverFinder,
  formatPatternObservation,
} from './insights/insights-coaching-formatters.js';
import {
  buildInsightsDashboardReport,
  buildProactiveScanReport,
} from './insights/insights-dashboard-builders.js';
import {
  NOT_ENOUGH_DATA,
  findCorrelations,
  formatAnomalyReport,
  hasAnySignal,
  synthesizeInsights,
} from './insights/insights-synthesis.js';

export interface SpendingSignal {
  category: string;
  amount: number;
  trend: 'up' | 'down' | 'stable';
  anomaly: boolean;
  triggerPattern?: string;
}

export interface TimeSignal {
  calendarDensity: 'light' | 'moderate' | 'heavy' | 'overloaded';
  productiveHoursRatio: number;
  meetingHeavyDays: number;
  freeTimeBlocks: number;
}

export interface HabitSignal {
  consistencyScore: number;
  recentSetbacks: string[];
  keystoneHabitActive: boolean;
}

export interface GoalSignal {
  activeGoals: number;
  onTrackGoals: number;
  stalledGoals: number;
  upcomingMilestones: string[];
}

export interface WealthSignal {
  checkFrequency: 'healthy' | 'elevated' | 'anxious';
  recentTrades: number;
  portfolioHealthScore: number;
  riskBehaviorMatch: boolean;
}

export interface CrossDomainSnapshot {
  spending: SpendingSignal[];
  time: TimeSignal | null;
  habits: HabitSignal | null;
  goals: GoalSignal | null;
  wealth: WealthSignal | null;
  correlations: CorrelationInsight[];
  timestamp: string;
}

export interface CorrelationInsight {
  domains: string[];
  pattern: string;
  confidence: 'high' | 'medium' | 'low';
  actionable: boolean;
  recommendation?: string;
}

export interface ProactiveInsight {
  type: 'anomaly' | 'correlation' | 'prediction' | 'opportunity' | 'warning';
  severity: 'info' | 'attention' | 'urgent';
  title: string;
  insight: string;
  evidence: string[];
  recommendation: string;
  connectedDomains: string[];
}

async function getSpendingSignalsFromMaya(userId: string): Promise<SpendingSignal[]> {
  const store = getFinancialStore();
  await store.loadUserData(userId);

  const budget = store.getMainBudget(userId);
  const triggers = store.getUserSpendingTriggers(userId);

  if (budget && budget.categories.length > 0) {
    return budget.categories.map((cat) => {
      const overBudget = cat.spent > cat.limit;
      const categoryTriggers = triggers.filter((t) =>
        t.purchase.toLowerCase().includes(cat.name.toLowerCase())
      );

      return {
        category: cat.name,
        amount: cat.spent,
        trend: overBudget ? 'up' : cat.spent < cat.limit * 0.5 ? 'down' : 'stable',
        anomaly: overBudget || categoryTriggers.length > 2,
        triggerPattern:
          categoryTriggers.length > 0 ? `${categoryTriggers[0].emotion}-driven` : undefined,
      };
    });
  }

  return [];
}

async function getHabitSignalsFromMaya(userId: string): Promise<HabitSignal | null> {
  const store = getFinancialStore();
  await store.loadUserData(userId);

  const recentTriggers = store.getRecentSpendingTriggers(userId, 14);
  if (recentTriggers.length === 0) return null;

  const emotionCounts: Record<string, number> = {};
  for (const t of recentTriggers) {
    emotionCounts[t.emotion] = (emotionCounts[t.emotion] || 0) + 1;
  }

  const negativeEmotions = ['stressed', 'bored', 'sad', 'anxious', 'lonely', 'tired'];
  const negativeCount = negativeEmotions.reduce((sum, e) => sum + (emotionCounts[e] || 0), 0);
  const consistencyScore = Math.max(0.3, 1 - negativeCount / Math.max(1, recentTriggers.length));

  return {
    consistencyScore,
    recentSetbacks: negativeCount > 3 ? ['Elevated stress-driven spending detected'] : [],
    keystoneHabitActive: consistencyScore > 0.7,
  };
}

async function getGoalSignalsFromMaya(userId: string): Promise<GoalSignal | null> {
  const store = getFinancialStore();
  await store.loadUserData(userId);

  const goals = store.getActiveSavingsGoals(userId);
  if (goals.length === 0) return null;

  const onTrack = goals.filter((g) => {
    if (!g.deadline) return true;
    const deadline = new Date(g.deadline);
    const createdMs = new Date(g.createdAt).getTime();
    const totalTime = deadline.getTime() - createdMs;
    const elapsed = Date.now() - createdMs;
    const expectedProgress = elapsed / totalTime;
    const actualProgress = g.currentAmount / g.targetAmount;
    return actualProgress >= expectedProgress * 0.8;
  });

  const upcomingMilestones = goals
    .filter((g) => {
      const progress = g.currentAmount / g.targetAmount;
      return progress > 0.75 && progress < 1;
    })
    .map((g) => `${g.name} (${Math.round((g.currentAmount / g.targetAmount) * 100)}% complete)`);

  return {
    activeGoals: goals.length,
    onTrackGoals: onTrack.length,
    stalledGoals: goals.length - onTrack.length,
    upcomingMilestones,
  };
}

export function createInsightsAnalysisTools() {
  return {
    synthesizeInsights: llm.tool({
      description: getToolDescription('synthesizeInsights'),
      parameters: z.object({
        focusDomains: z
          .array(z.enum(['spending', 'time', 'habits', 'goals', 'wealth', 'all']))
          .default(['all'])
          .describe('Which domains to focus on'),
        timeframe: z
          .enum(['week', 'month', 'quarter'])
          .default('month')
          .describe('Time period for analysis'),
      }),
      execute: async ({ focusDomains, timeframe }, { ctx }) => {
        const userId = getUserId({ ctx });
        getLogger().info(
          { focusDomains, timeframe, userId },
          '🔬 Peter synthesizing cross-domain insights'
        );

        const [spendingData, habitData, goalData] = await Promise.all([
          getSpendingSignalsFromMaya(userId),
          getHabitSignalsFromMaya(userId),
          getGoalSignalsFromMaya(userId),
        ]);

        const snapshot: CrossDomainSnapshot = {
          spending: spendingData,
          time: null,
          habits: habitData,
          goals: goalData,
          wealth: null,
          correlations: [],
          timestamp: new Date().toISOString(),
        };
        if (!hasAnySignal(snapshot)) return NOT_ENOUGH_DATA;

        snapshot.correlations = findCorrelations(snapshot);
        return synthesizeInsights(snapshot);
      },
    }),

    spotAnomalies: llm.tool({
      description: getToolDescription('spotAnomalies'),
      parameters: z.object({
        domain: z
          .enum(['spending', 'habits', 'time', 'goals', 'wealth', 'all'])
          .default('all')
          .describe('Domain to analyze for anomalies'),
      }),
      execute: async ({ domain }, { ctx }) => {
        const userId = getUserId({ ctx });
        getLogger().info({ domain, userId }, '🔍 Peter spotting anomalies');

        const wantsAll = domain === 'all';
        const [spending, habits, goals] = await Promise.all([
          wantsAll || domain === 'spending' ? getSpendingSignalsFromMaya(userId) : [],
          wantsAll || domain === 'habits' ? getHabitSignalsFromMaya(userId) : null,
          wantsAll || domain === 'goals' ? getGoalSignalsFromMaya(userId) : null,
        ]);

        return formatAnomalyReport(domain, spending, habits, goals);
      },
    }),

    findCorrelation: llm.tool({
      description: getToolDescription('findCorrelation'),
      parameters: z.object({
        domain1: z.enum(['spending', 'time', 'habits', 'goals', 'wealth']).describe('First domain'),
        domain2: z
          .enum(['spending', 'time', 'habits', 'goals', 'wealth'])
          .describe('Second domain'),
      }),
      execute: async ({ domain1, domain2 }) => {
        getLogger().info({ domain1, domain2 }, '🔗 Peter finding cross-domain correlation');
        return `I can't measure a link between ${domain1} and ${domain2} yet. A link needs a few weeks of both kinds of data side by side, so I won't describe one from nothing. ${NOT_ENOUGH_DATA}`;
      },
    }),

    projectTrends: llm.tool({
      description: getToolDescription('projectTrends'),
      parameters: z.object({
        domain: z.enum(['spending', 'habits', 'goals', 'overall']).describe('What to project'),
        timeframe: z
          .enum(['week', 'month', 'quarter'])
          .default('month')
          .describe('How far to project'),
      }),
      execute: async ({ domain, timeframe }) => {
        getLogger().info({ domain, timeframe }, '📈 Peter projecting trends');
        return `I can't project your ${domain} for the next ${timeframe} yet. A projection needs a history of your own numbers, and a guess would sound like a forecast. ${NOT_ENOUGH_DATA}`;
      },
    }),

    generateBehavioralInsight: llm.tool({
      description: getToolDescription('generateBehavioralInsight'),
      parameters: z.object({
        behavior: z.string().describe('The behavior to analyze'),
        context: z.string().optional().describe('Additional context about when/why it happens'),
      }),
      execute: async ({ behavior, context }) => {
        getLogger().info({ behavior, context }, '🧠 Peter generating behavioral insight');
        return formatBehavioralInsight(behavior, context);
      },
    }),

    createInsightBriefing: llm.tool({
      description: getToolDescription('createInsightBriefing'),
      parameters: z.object({
        topic: z.string().describe('Topic to brief on'),
        depth: z.enum(['quick', 'standard', 'deep']).default('standard').describe('How detailed'),
      }),
      execute: async ({ topic, depth }) => {
        getLogger().info({ topic, depth }, '📋 Peter creating insight briefing');
        return formatInsightBriefing(topic, depth);
      },
    }),

    findTheLever: llm.tool({
      description: getToolDescription('findTheLever'),
      parameters: z.object({
        currentChallenges: z.array(z.string()).describe('List of challenges they are facing'),
      }),
      execute: async ({ currentChallenges }) => {
        getLogger().info(
          { challengeCount: currentChallenges.length },
          '🎯 Peter finding the lever'
        );
        return formatLeverFinder(currentChallenges);
      },
    }),

    runProactiveInsightScan: llm.tool({
      description: getToolDescription('runProactiveInsightScan'),
      parameters: z.object({
        scanDepth: z
          .enum(['quick', 'standard', 'deep'])
          .default('standard')
          .describe('How thorough to scan'),
      }),
      execute: async ({ scanDepth }, { ctx }) => {
        const userId = getUserId({ ctx });
        getLogger().info({ scanDepth, userId }, '🔭 Peter running proactive insight scan');

        const store = getFinancialStore();
        await store.loadUserData(userId);
        return buildProactiveScanReport({
          scanDepth,
          budget: store.getMainBudget(userId),
          goals: store.getActiveSavingsGoals(userId),
          recentTriggers: store.getRecentSpendingTriggers(userId, 14),
          now: new Date(),
        });
      },
    }),

    logPatternObservation: llm.tool({
      description: getToolDescription('logPatternObservation'),
      parameters: z.object({
        observation: z.string().describe('What the user noticed'),
        domain: z
          .enum([
            'spending',
            'time',
            'habits',
            'energy',
            'relationships',
            'work',
            'health',
            'other',
          ])
          .describe('Which area of life'),
        potentialPattern: z.string().optional().describe('Any pattern hypothesis'),
        triggerContext: z.string().optional().describe('What was happening when noticed'),
      }),
      execute: async ({ observation, domain, potentialPattern, triggerContext }, { ctx }) => {
        const userId = getUserId({ ctx });
        getLogger().info({ observation, domain, userId }, '📓 Peter logging pattern observation');
        return formatPatternObservation({
          observation,
          domain,
          potentialPattern,
          triggerContext,
          now: new Date(),
        });
      },
    }),

    detectBehavioralBias: llm.tool({
      description: getToolDescription('detectBehavioralBias'),
      parameters: z.object({
        situation: z.string().describe('The decision or behavior to analyze'),
        context: z.string().optional().describe('Additional context'),
        recentHistory: z.string().optional().describe('Has this happened before?'),
      }),
      execute: async ({ situation, context, recentHistory }) => {
        getLogger().info({ situation }, '🧠 Peter detecting behavioral biases');
        return formatBehavioralBiasAnalysis({ situation, context, recentHistory });
      },
    }),

    generateInsightsDashboard: llm.tool({
      description: getToolDescription('generateInsightsDashboard'),
      parameters: z.object({
        includeRecommendations: z
          .boolean()
          .default(true)
          .describe('Include action recommendations'),
      }),
      execute: async ({ includeRecommendations }, { ctx }) => {
        const userId = getUserId({ ctx });
        getLogger().info({ userId }, '📊 Peter generating insights dashboard');

        const store = getFinancialStore();
        await store.loadUserData(userId);
        return buildInsightsDashboardReport({
          includeRecommendations,
          budget: store.getMainBudget(userId),
          goals: store.getActiveSavingsGoals(userId),
          triggers: store.getUserSpendingTriggers(userId),
          now: new Date(),
        });
      },
    }),
  };
}

export default createInsightsAnalysisTools;

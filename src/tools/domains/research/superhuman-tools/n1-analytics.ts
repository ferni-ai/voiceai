/**
 * N=1 Personal Analytics Tools
 *
 * Thin LiveKit tool-registration facade delegating execution to single-purpose
 * analytics modules under `./n1-analytics/`.
 *
 * @module tools/domains/research/superhuman-tools/n1-analytics
 */

import { z } from 'zod';
import { llm } from '@livekit/agents';
import type { DecisionRecord } from './types.js';
import { executeRecordDecision, executeRecordDecisionOutcome } from './n1-analytics/decisions.js';
import { executeAnalyzeDecisionQuality } from './n1-analytics/decision-quality.js';
import { executeAnalyzeSleepCorrelations, executeRecordSleepData } from './n1-analytics/sleep.js';
import { executePredictEnergy, executeRecordEnergyLevel } from './n1-analytics/energy.js';
import { executeAnalyzePeakPerformance } from './n1-analytics/peak-performance.js';
import { executeCalculateLifestyleImpact } from './n1-analytics/lifestyle.js';
import type { AnalyticsToolResult } from './n1-analytics/stats.js';

export const recordDecision = llm.tool({
  description:
    'Record a decision you made. Peter will track patterns to show you when you make your best and worst decisions.',
  parameters: z.object({
    decision: z.string().describe('What decision did you make?'),
    domain: z
      .enum(['financial', 'career', 'health', 'relationship', 'habit', 'purchase', 'other'])
      .describe('What area of life?'),
    sleepHours: z.number().optional().describe('Hours of sleep last night'),
    stressLevel: z.number().min(1).max(10).optional().describe('Current stress 1-10'),
    energyLevel: z.number().min(1).max(10).optional().describe('Current energy 1-10'),
    tags: z.array(z.string()).optional().describe('Tags for this decision'),
  }),
  execute: async (
    params: {
      decision: string;
      domain: DecisionRecord['domain'];
      sleepHours?: number;
      stressLevel?: number;
      energyLevel?: number;
      tags?: string[];
    },
    { ctx }: { ctx: unknown }
  ): Promise<AnalyticsToolResult> => executeRecordDecision(params, ctx),
});

export const recordDecisionOutcome = llm.tool({
  description:
    'Record the outcome of a past decision. This helps Peter learn when you make your best decisions.',
  parameters: z.object({
    decisionKeywords: z.string().describe('Keywords to find the decision'),
    wasReversed: z.boolean().describe('Did you reverse or regret this decision?'),
    satisfaction: z.number().min(1).max(10).describe('How satisfied are you? 1-10'),
  }),
  execute: async (
    params: { decisionKeywords: string; wasReversed: boolean; satisfaction: number },
    { ctx }: { ctx: unknown }
  ): Promise<AnalyticsToolResult> => executeRecordDecisionOutcome(params, ctx),
});

export const analyzeDecisionQuality = llm.tool({
  description:
    'Analyze patterns in your decision quality. Find out WHEN you make your best decisions - time of day, day of week, sleep levels, etc. This is something no human friend could track for you.',
  parameters: z.object({
    domain: z
      .enum(['financial', 'career', 'health', 'relationship', 'habit', 'purchase', 'all'])
      .default('all')
      .describe('Which domain to analyze'),
  }),
  execute: async (
    params: { domain: string },
    { ctx }: { ctx: unknown }
  ): Promise<AnalyticsToolResult> => executeAnalyzeDecisionQuality(params, ctx),
});

export const recordSleepData = llm.tool({
  description:
    'Record your sleep data. Peter will correlate this with your spending, mood, productivity, and decisions to find YOUR patterns.',
  parameters: z.object({
    hoursSlept: z.number().min(0).max(24).describe('Hours of sleep last night'),
    quality: z.number().min(1).max(10).optional().describe('Sleep quality 1-10'),
  }),
  execute: async (
    params: { hoursSlept: number; quality?: number },
    { ctx }: { ctx: unknown }
  ): Promise<AnalyticsToolResult> => executeRecordSleepData(params, ctx),
});

export const analyzeSleepCorrelations = llm.tool({
  description:
    "Analyze how your sleep correlates with spending, decisions, and productivity. This reveals patterns you'd never notice yourself.",
  parameters: z.object({}),
  execute: async (
    _params: Record<string, never>,
    { ctx }: { ctx: unknown }
  ): Promise<AnalyticsToolResult> => executeAnalyzeSleepCorrelations(ctx),
});

export const recordEnergyLevel = llm.tool({
  description:
    'Record your current energy level. Over time, Peter will learn to PREDICT your energy throughout the day.',
  parameters: z.object({
    level: z.number().min(1).max(10).describe('Current energy level 1-10'),
    notes: z.string().optional().describe('What might be affecting your energy?'),
  }),
  execute: async (
    params: { level: number; notes?: string },
    { ctx }: { ctx: unknown }
  ): Promise<AnalyticsToolResult> => executeRecordEnergyLevel(params, ctx),
});

export const predictEnergy = llm.tool({
  description:
    'Predict your energy levels for today based on your patterns. Know your peaks and valleys BEFORE they happen.',
  parameters: z.object({
    sleepLastNight: z.number().optional().describe('Hours of sleep last night'),
    calendarLoad: z
      .enum(['light', 'moderate', 'heavy', 'overloaded'])
      .optional()
      .describe("Today's calendar density"),
  }),
  execute: async (
    params: { sleepLastNight?: number; calendarLoad?: string },
    { ctx }: { ctx: unknown }
  ): Promise<AnalyticsToolResult> => executePredictEnergy(params, ctx),
});

export const analyzePeakPerformance = llm.tool({
  description:
    'Map YOUR personal peak performance times for creative work, analytical work, decisions, and communication. No generic advice - this is YOUR data.',
  parameters: z.object({}),
  execute: async (
    _params: Record<string, never>,
    { ctx }: { ctx: unknown }
  ): Promise<AnalyticsToolResult> => executeAnalyzePeakPerformance(ctx),
});

export const calculateLifestyleImpact = llm.tool({
  description:
    'Predict how a lifestyle change will ripple through your life. See the cascade effects BEFORE you make the change.',
  parameters: z.object({
    change: z.string().describe('What change are you considering?'),
    type: z
      .enum([
        'habit_add',
        'habit_remove',
        'schedule_change',
        'diet_change',
        'exercise_change',
        'sleep_change',
        'work_change',
        'relationship_change',
      ])
      .describe('Type of change'),
    magnitude: z.enum(['small', 'medium', 'large']).describe('How big is this change?'),
  }),
  execute: async (
    params: { change: string; type: string; magnitude: string },
    { ctx }: { ctx: unknown }
  ): Promise<string> => {
    await Promise.resolve();
    return executeCalculateLifestyleImpact(params, ctx);
  },
});

export const n1AnalyticsTools = {
  recordDecision,
  recordDecisionOutcome,
  analyzeDecisionQuality,
  recordSleepData,
  analyzeSleepCorrelations,
  recordEnergyLevel,
  predictEnergy,
  analyzePeakPerformance,
  calculateLifestyleImpact,
};

export default n1AnalyticsTools;

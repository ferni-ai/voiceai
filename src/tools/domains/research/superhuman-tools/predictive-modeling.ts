/**
 * Predictive Personal Modeling Tools
 *
 * Thin LiveKit tool-registration facade delegating execution to single-purpose
 * modeling modules under `./predictive-modeling/`.
 *
 * @module tools/domains/research/superhuman-tools/predictive-modeling
 */

import { z } from 'zod';
import { llm } from '@livekit/agents';
import {
  executePredictGoalSuccess,
  executeRecordGoalProgress,
} from './predictive-modeling/goals.js';
import { executeProjectBehavioralTrajectory } from './predictive-modeling/trajectory.js';
import { executeAnalyzeHabitSurvival, executeRecordHabit } from './predictive-modeling/habits.js';
import { executeAnalyzeCounterfactual } from './predictive-modeling/counterfactual.js';
import { executePredictLifeEventImpact } from './predictive-modeling/life-events.js';

export const recordGoalProgress = llm.tool({
  description:
    'Record progress on a goal. Over time, Peter will learn to predict your goal completion probability.',
  parameters: z.object({
    goalName: z.string().describe('Name of the goal'),
    currentProgress: z.number().min(0).max(100).describe('Current progress (0-100%)'),
    notes: z.string().optional().describe('Notes on progress'),
  }),
  execute: async (
    params: { goalName: string; currentProgress: number; notes?: string },
    { ctx }: { ctx: unknown }
  ): Promise<string> => executeRecordGoalProgress(params, ctx),
});

export const predictGoalSuccess = llm.tool({
  description:
    'Predict the probability of completing a goal based on YOUR patterns. Not generic advice - YOUR actual success patterns.',
  parameters: z.object({
    goalName: z.string().describe('Name of the goal to predict'),
  }),
  execute: async (params: { goalName: string }, { ctx }: { ctx: unknown }): Promise<string> =>
    executePredictGoalSuccess(params, ctx),
});

export const projectBehavioralTrajectory = llm.tool({
  description:
    'See where your current patterns lead. Project 1, 3, 6, and 12 months into YOUR future based on YOUR data.',
  parameters: z.object({
    domain: z
      .enum(['spending', 'habits', 'goals', 'energy', 'productivity', 'relationships'])
      .describe('Life domain to project'),
  }),
  execute: async (params: { domain: string }, { ctx }: { ctx: unknown }): Promise<string> => {
    await Promise.resolve();
    return executeProjectBehavioralTrajectory(params, ctx);
  },
});

export const recordHabit = llm.tool({
  description:
    'Record a habit completion or break. Over time, Peter will predict which habits will survive.',
  parameters: z.object({
    habitName: z.string().describe('Name of the habit'),
    completed: z.boolean().describe('Did you complete it today?'),
    notes: z.string().optional().describe('Any notes'),
  }),
  execute: async (
    params: { habitName: string; completed: boolean; notes?: string },
    { ctx }: { ctx: unknown }
  ): Promise<string> => executeRecordHabit(params, ctx),
});

export const analyzeHabitSurvival = llm.tool({
  description:
    'Predict whether a habit will survive based on YOUR patterns. See survival probability over time and risk periods.',
  parameters: z.object({
    habitName: z.string().describe('Name of the habit to analyze'),
  }),
  execute: async (params: { habitName: string }, { ctx }: { ctx: unknown }): Promise<string> =>
    executeAnalyzeHabitSurvival(params, ctx),
});

export const analyzeCounterfactual = llm.tool({
  description:
    "What would have happened if you'd made a different choice? Backtest your decisions against alternatives.",
  parameters: z.object({
    decision: z.string().describe('The decision you made'),
    alternative: z.string().describe('What you could have done instead'),
    domain: z
      .enum(['financial', 'career', 'health', 'relationship', 'habit'])
      .describe('Domain of decision'),
    timeframe: z.string().describe('How long ago (e.g., "6 months", "1 year")'),
  }),
  execute: async (
    params: { decision: string; alternative: string; domain: string; timeframe: string },
    { ctx }: { ctx: unknown }
  ): Promise<string> => {
    await Promise.resolve();
    return executeAnalyzeCounterfactual(params, ctx);
  },
});

export const predictLifeEventImpact = llm.tool({
  description:
    'Predict how a major life event will ripple through your life. See impacts across domains and timeline.',
  parameters: z.object({
    event: z.string().describe('The life event'),
    eventType: z
      .enum([
        'job_change',
        'move',
        'relationship_start',
        'relationship_end',
        'child',
        'health_change',
        'financial_windfall',
        'financial_loss',
        'education_start',
        'retirement',
      ])
      .describe('Type of event'),
    magnitude: z.enum(['minor', 'moderate', 'major']).describe('Size of the event'),
  }),
  execute: async (
    params: { event: string; eventType: string; magnitude: string },
    { ctx }: { ctx: unknown }
  ): Promise<string> => {
    await Promise.resolve();
    return executePredictLifeEventImpact(params, ctx);
  },
});

export const predictiveModelingTools = {
  recordGoalProgress,
  predictGoalSuccess,
  projectBehavioralTrajectory,
  recordHabit,
  analyzeHabitSurvival,
  analyzeCounterfactual,
  predictLifeEventImpact,
};

export default predictiveModelingTools;

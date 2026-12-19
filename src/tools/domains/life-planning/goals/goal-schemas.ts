/**
 * Goal Management Tool Parameter Schemas
 *
 * Shared Zod input schemas for Jordan's goal management and life portfolio
 * tools.
 *
 * @module tools/domains/life-planning/goals/goal-schemas
 */

import { z } from 'zod';

const goalCategoryEnum = z.enum([
  'career',
  'financial',
  'health',
  'relationships',
  'personal-growth',
  'home',
  'travel',
  'giving',
  'fun',
]);

const goalTimeframeEnum = z.enum([
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'annual',
  'multi-year',
  'life',
]);

const goalStatusEnum = z.enum([
  'not-started',
  'in-progress',
  'on-track',
  'at-risk',
  'completed',
  'abandoned',
]);

export const createGoalParameters = z.object({
  title: z.string().describe('Clear, specific goal title'),
  category: goalCategoryEnum.describe('Life category for this goal'),
  timeframe: goalTimeframeEnum.describe('Timeframe for achieving this goal'),
  targetDate: z.string().optional().describe('Target completion date (e.g., "December 31, 2025")'),
  targetValue: z.number().optional().describe('Numeric target (e.g., 10000 for savings)'),
  unit: z.string().optional().describe('Unit for the target (e.g., "dollars", "books", "miles")'),
  description: z.string().optional().describe('Additional details about the goal'),
  userId: z.string().optional().default('default').describe('User identifier'),
});

export const updateGoalProgressParameters = z.object({
  goalTitle: z.string().describe('Title of the goal to update (partial match)'),
  progressPercent: z.number().min(0).max(100).optional().describe('Overall progress percentage'),
  currentValue: z.number().optional().describe('Current numeric value (if goal has a target)'),
  status: goalStatusEnum.optional().describe('Current status'),
  userId: z.string().optional().default('default').describe('User identifier'),
});

export const getGoalsSummaryParameters = z.object({
  category: z
    .enum([
      'career',
      'financial',
      'health',
      'relationships',
      'personal-growth',
      'home',
      'travel',
      'giving',
      'fun',
      'all',
    ])
    .optional()
    .default('all')
    .describe('Filter by category'),
  timeframe: z
    .enum(['daily', 'weekly', 'monthly', 'quarterly', 'annual', 'multi-year', 'life', 'all'])
    .optional()
    .default('all')
    .describe('Filter by timeframe'),
  userId: z.string().optional().default('default').describe('User identifier'),
});

export const addGoalMilestoneParameters = z.object({
  goalTitle: z.string().describe('Title of the goal (partial match)'),
  milestoneTitle: z.string().describe('Title of the milestone'),
  targetDate: z.string().optional().describe('Target date for the milestone'),
  userId: z.string().optional().default('default').describe('User identifier'),
});

export const getLifePortfolioParameters = z.object({
  userId: z.string().optional().default('default').describe('User identifier'),
});

export const updatePortfolioSatisfactionParameters = z.object({
  category: goalCategoryEnum.describe('Life category to rate'),
  satisfaction: z.number().min(1).max(10).describe('Satisfaction score 1-10'),
  focus: z
    .enum(['maintain', 'improve', 'transform'])
    .optional()
    .describe('Focus level: maintain (happy), improve (some work), transform (major change)'),
  userId: z.string().optional().default('default').describe('User identifier'),
});

export const getGoalIdeasParameters = z.object({
  category: goalCategoryEnum.describe('Life category to explore'),
});

export const runQuarterlyReviewParameters = z.object({
  userId: z.string().optional().default('default').describe('User identifier'),
});

export const addGoalReflectionParameters = z.object({
  goalTitle: z.string().describe('Title of the goal (partial match)'),
  type: z
    .enum(['check-in', 'celebration', 'obstacle', 'lesson', 'pivot'])
    .describe('Type of reflection'),
  content: z.string().describe('Your reflection'),
  userId: z.string().optional().default('default').describe('User identifier'),
});

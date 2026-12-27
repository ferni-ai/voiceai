/**
 * Goal Management System - Jordan's Life Goals Coordination
 *
 * Comprehensive goal management including:
 * - Annual goals and quarterly reviews
 * - Life vision and portfolio dashboard
 * - Goal tracking across all life areas
 * - Integration with Maya (financial goals) and Alex (scheduling)
 *
 * Jordan helps users set, track, and achieve their life goals.
 */

import { llm } from '@livekit/agents';
import { syncGoalToCalendar } from '../../../services/calendar/calendar-bridge.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { generateId, getLogger } from '../../utils/tool-helpers.js';
import { sanitizePlainText } from '../../validation.js';
import type { ToolContext } from '../../registry/types.js';
import { forCaller } from './goal-caller.js';
import {
  hydrateUserGoalCache,
  persistGoalRecord,
  persistPortfolioRecord,
} from './goal-persistence.js';
import {
  validateGoalDescription,
  validateGoalTitle,
  validateTargetValue,
} from './goal-validation.js';
import {
  queryActiveGoals,
  queryEventsNearDate,
  queryUpcomingMilestones,
} from './goals/goal-enrichment.js';
import {
  formatGoalCreated,
  formatGoalIdeas,
  formatGoalProgressUpdated,
  formatGoalsSummary,
  formatLifePortfolio,
  formatMilestoneAdded,
  formatPortfolioSatisfactionUpdated,
  formatQuarterlyReview,
  formatReflectionAdded,
} from './goals/goal-formatters.js';
import {
  addGoalMilestoneParameters,
  addGoalReflectionParameters,
  createGoalParameters,
  getGoalIdeasParameters,
  getGoalsSummaryParameters,
  getLifePortfolioParameters,
  runQuarterlyReviewParameters,
  updateGoalProgressParameters,
  updatePortfolioSatisfactionParameters,
} from './goals/goal-schemas.js';
import {
  GOAL_CATEGORIES,
  type Goal,
  type GoalCategory,
  type GoalMilestone,
  type GoalReflection,
  type GoalStatus,
  type GoalTimeframe,
  type LifePortfolio,
  type PortfolioCategory,
} from './goals/goal-types.js';

export type {
  Goal,
  GoalCategory,
  GoalMilestone,
  GoalReflection,
  GoalStatus,
  GoalTimeframe,
  LifePortfolio,
  PortfolioCategory,
} from './goals/goal-types.js';

// In-memory cache (hydrated from LifeDataStore per user)
const goals = new Map<string, Goal>();
const portfolios = new Map<string, LifePortfolio>();
const hydratedUsers = new Set<string>();

export async function hydrateUserGoals(userId: string): Promise<Goal[]> {
  await hydrateUserGoalCache(userId, goals, portfolios, hydratedUsers);
  return getUserGoals(userId);
}

function getUserGoals(userId: string): Goal[] {
  return Array.from(goals.values()).filter((g) => g.userId === userId);
}

function getGoalsByCategory(userId: string, category: GoalCategory): Goal[] {
  return getUserGoals(userId).filter((g) => g.category === category);
}

// ============================================================================
// CORE FUNCTIONS
// ============================================================================

export async function createGoal(
  userId: string,
  title: string,
  category: GoalCategory,
  timeframe: GoalTimeframe,
  targetDate?: Date,
  targetValue?: number,
  unit?: string,
  description?: string
): Promise<Goal> {
  const titleValidation = validateGoalTitle(title);
  if (!titleValidation.valid) {
    throw new Error(titleValidation.error);
  }

  const descValidation = validateGoalDescription(description);
  if (!descValidation.valid) {
    throw new Error(descValidation.error);
  }

  const targetValidation = validateTargetValue(targetValue);
  if (!targetValidation.valid) {
    throw new Error(targetValidation.error);
  }

  const sanitizedTitle = titleValidation.sanitized!;
  const sanitizedDesc = descValidation.sanitized;
  const sanitizedTarget = targetValidation.sanitized;
  const sanitizedUnit = unit ? sanitizePlainText(unit, 50) : undefined;
  const id = generateId('goal');

  const goal: Goal = {
    id,
    userId,
    title: sanitizedTitle,
    description: sanitizedDesc,
    category,
    timeframe,
    startDate: new Date(),
    targetDate,
    status: 'not-started',
    progressPercent: 0,
    milestones: [],
    targetValue: sanitizedTarget,
    currentValue: 0,
    unit: sanitizedUnit,
    notes: '',
    reflections: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  goals.set(id, goal);
  await persistGoalRecord(goal);

  getLogger().info({ goalId: id, titleLength: title.length, category, timeframe }, 'Goal created');

  if (targetDate) {
    try {
      await syncGoalToCalendar(userId, id, sanitizedTitle, targetDate, {
        description: sanitizedDesc,
        category,
      });
      getLogger().info({ goalId: id }, 'Goal deadline synced to calendar');
    } catch (calendarError) {
      getLogger().warn(
        { error: String(calendarError), goalId: id },
        'Failed to sync goal to calendar'
      );
    }
  }

  return goal;
}

function applyGoalProgress(
  goalId: string,
  progressPercent?: number,
  currentValue?: number,
  status?: GoalStatus
): Goal | undefined {
  const goal = goals.get(goalId);
  if (!goal) return undefined;

  if (progressPercent !== undefined) goal.progressPercent = Math.min(100, progressPercent);
  if (currentValue !== undefined) goal.currentValue = currentValue;
  if (status) goal.status = status;

  if (goal.targetValue && goal.currentValue !== undefined) {
    goal.progressPercent = Math.min(100, Math.round((goal.currentValue / goal.targetValue) * 100));
  }

  if (goal.progressPercent === 100 && goal.status !== 'completed') {
    goal.status = 'completed';
    goal.completedDate = new Date();
  } else if (goal.progressPercent > 0 && goal.status === 'not-started') {
    goal.status = 'in-progress';
  }

  goal.updatedAt = new Date();
  goals.set(goalId, goal);
  return goal;
}

export function updateGoalProgress(
  goalId: string,
  progressPercent?: number,
  currentValue?: number,
  status?: GoalStatus
): Goal | undefined {
  const goal = applyGoalProgress(goalId, progressPercent, currentValue, status);
  if (goal) void persistGoalRecord(goal);
  return goal;
}

function applyGoalMilestone(
  goalId: string,
  title: string,
  targetDate?: Date
): { goal: Goal; milestone: GoalMilestone } | undefined {
  const goal = goals.get(goalId);
  if (!goal) return undefined;

  const milestone: GoalMilestone = {
    id: generateId('milestone'),
    title,
    targetDate,
    completed: false,
  };

  goal.milestones.push(milestone);
  goal.updatedAt = new Date();
  goals.set(goalId, goal);
  return { goal, milestone };
}

export function addGoalMilestone(
  goalId: string,
  title: string,
  targetDate?: Date
): GoalMilestone | undefined {
  const res = applyGoalMilestone(goalId, title, targetDate);
  if (!res) return undefined;
  void persistGoalRecord(res.goal);
  return res.milestone;
}

function applyGoalReflection(
  goalId: string,
  type: GoalReflection['type'],
  content: string
): { goal: Goal; reflection: GoalReflection } | undefined {
  const goal = goals.get(goalId);
  if (!goal) return undefined;

  const reflection: GoalReflection = {
    id: generateId('reflection'),
    date: new Date(),
    type,
    content,
  };

  goal.reflections.push(reflection);
  goal.updatedAt = new Date();
  goals.set(goalId, goal);
  return { goal, reflection };
}

export function addGoalReflection(
  goalId: string,
  type: GoalReflection['type'],
  content: string
): GoalReflection | undefined {
  const res = applyGoalReflection(goalId, type, content);
  if (!res) return undefined;
  void persistGoalRecord(res.goal);
  return res.reflection;
}

export function getOrCreatePortfolio(userId: string): LifePortfolio {
  let portfolio = portfolios.get(userId);

  if (!portfolio) {
    portfolio = {
      userId,
      categories: {} as Record<GoalCategory, PortfolioCategory>,
      overallScore: 5,
    };

    GOAL_CATEGORIES.forEach((cat) => {
      portfolio!.categories[cat] = {
        category: cat,
        satisfaction: 5,
        goals: [],
        focus: 'maintain',
      };
    });

    portfolios.set(userId, portfolio);
  }

  Object.keys(portfolio.categories).forEach((cat) => {
    portfolio!.categories[cat as GoalCategory].goals = getGoalsByCategory(
      userId,
      cat as GoalCategory
    );
  });

  return portfolio;
}

function applyPortfolioSatisfaction(
  userId: string,
  category: GoalCategory,
  satisfaction: number,
  focus?: 'maintain' | 'improve' | 'transform'
): LifePortfolio {
  const portfolio = getOrCreatePortfolio(userId);

  portfolio.categories[category].satisfaction = Math.max(1, Math.min(10, satisfaction));
  if (focus) portfolio.categories[category].focus = focus;

  const scores = Object.values(portfolio.categories).map((c) => c.satisfaction);
  portfolio.overallScore =
    Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;

  portfolios.set(userId, portfolio);
  return portfolio;
}

export function updatePortfolioSatisfaction(
  userId: string,
  category: GoalCategory,
  satisfaction: number,
  focus?: 'maintain' | 'improve' | 'transform'
): LifePortfolio {
  const portfolio = applyPortfolioSatisfaction(userId, category, satisfaction, focus);
  void persistPortfolioRecord(portfolio);
  return portfolio;
}

// ============================================================================
// CONTEXT ENRICHMENT HELPERS
// ============================================================================

export function getActiveGoals(userId: string): ReturnType<typeof queryActiveGoals> {
  return queryActiveGoals(goals.values(), userId);
}

export function getUpcomingMilestones(
  userId: string,
  withinDays = 90
): ReturnType<typeof queryUpcomingMilestones> {
  return queryUpcomingMilestones(goals.values(), userId, new Date(), withinDays);
}

export function findEventsNearDate(
  userId: string,
  targetDate: Date,
  windowDays = 7
): ReturnType<typeof queryEventsNearDate> {
  return queryEventsNearDate(goals.values(), userId, targetDate, windowDays);
}

// ============================================================================
// TOOL DEFINITIONS
// ============================================================================

export function createGoalManagementTools(built?: Pick<ToolContext, 'userId'>) {
  return {
    createGoal: llm.tool({
      description: getToolDescription('createGoal'),
      parameters: createGoalParameters,
      execute: forCaller(built, async (userId, args) => {
        const { title, category, timeframe, targetDate, targetValue, unit, description } = args;
        const parsedDate = targetDate ? new Date(targetDate) : undefined;
        await createGoal(
          userId,
          title,
          category,
          timeframe,
          parsedDate,
          targetValue,
          unit,
          description
        );
        return formatGoalCreated({ title, category, timeframe, parsedDate, targetValue, unit });
      }),
    }),

    updateGoalProgress: llm.tool({
      description: getToolDescription('updateGoalProgress'),
      parameters: updateGoalProgressParameters,
      execute: forCaller(
        built,
        async (userId, { goalTitle, progressPercent, currentValue, status }) => {
          const userGoals = await hydrateUserGoals(userId);
          const goal = userGoals.find((g) =>
            g.title.toLowerCase().includes(goalTitle.toLowerCase())
          );
          if (!goal) {
            return `Couldn't find a goal matching "${goalTitle}". Your goals:\n${userGoals.map((g) => `• ${g.title}`).join('\n')}`;
          }

          const previousProgress = goal.progressPercent;
          const updated = applyGoalProgress(goal.id, progressPercent, currentValue, status);
          if (!updated) return `Had trouble updating that goal. Give it another shot?`;
          await persistGoalRecord(updated);
          return formatGoalProgressUpdated(updated, previousProgress);
        }
      ),
    }),

    getGoalsSummary: llm.tool({
      description: getToolDescription('getGoalsSummary'),
      parameters: getGoalsSummaryParameters,
      execute: forCaller(built, async (userId, { category = 'all', timeframe = 'all' }) => {
        let userGoals = await hydrateUserGoals(userId);
        if (category !== 'all') userGoals = userGoals.filter((g) => g.category === category);
        if (timeframe !== 'all') userGoals = userGoals.filter((g) => g.timeframe === timeframe);
        return formatGoalsSummary(userGoals, category, timeframe);
      }),
    }),

    addGoalMilestone: llm.tool({
      description: getToolDescription('addGoalMilestone'),
      parameters: addGoalMilestoneParameters,
      execute: forCaller(built, async (userId, { goalTitle, milestoneTitle, targetDate }) => {
        const userGoals = await hydrateUserGoals(userId);
        const goal = userGoals.find((g) => g.title.toLowerCase().includes(goalTitle.toLowerCase()));
        if (!goal) return `Couldn't find a goal matching "${goalTitle}".`;

        const parsedDate = targetDate ? new Date(targetDate) : undefined;
        const added = applyGoalMilestone(goal.id, milestoneTitle, parsedDate);
        if (!added) return `Couldn't add that milestone. Want to try again?`;
        await persistGoalRecord(added.goal);
        return formatMilestoneAdded(goal, milestoneTitle, parsedDate);
      }),
    }),

    getLifePortfolio: llm.tool({
      description: getToolDescription('getLifePortfolio'),
      parameters: getLifePortfolioParameters,
      execute: forCaller(built, async (userId) => {
        await hydrateUserGoals(userId);
        return formatLifePortfolio(getOrCreatePortfolio(userId));
      }),
    }),

    updatePortfolioSatisfaction: llm.tool({
      description: getToolDescription('updatePortfolioSatisfaction'),
      parameters: updatePortfolioSatisfactionParameters,
      execute: forCaller(built, async (userId, { category, satisfaction, focus }) => {
        await hydrateUserGoals(userId);
        const portfolio = applyPortfolioSatisfaction(userId, category, satisfaction, focus);
        await persistPortfolioRecord(portfolio);
        return formatPortfolioSatisfactionUpdated(
          category,
          satisfaction,
          focus,
          portfolio.overallScore
        );
      }),
    }),

    getGoalIdeas: llm.tool({
      description: getToolDescription('getGoalIdeas'),
      parameters: getGoalIdeasParameters,
      execute: async ({ category }) => formatGoalIdeas(category),
    }),

    runQuarterlyReview: llm.tool({
      description: getToolDescription('runQuarterlyReview'),
      parameters: runQuarterlyReviewParameters,
      execute: forCaller(built, async (userId) => {
        const userGoals = await hydrateUserGoals(userId);
        return formatQuarterlyReview(userGoals, getOrCreatePortfolio(userId));
      }),
    }),

    addGoalReflection: llm.tool({
      description: getToolDescription('addGoalReflection'),
      parameters: addGoalReflectionParameters,
      execute: forCaller(built, async (userId, { goalTitle, type, content }) => {
        const userGoals = await hydrateUserGoals(userId);
        const goal = userGoals.find((g) => g.title.toLowerCase().includes(goalTitle.toLowerCase()));
        if (!goal) return `Couldn't find a goal matching "${goalTitle}".`;

        const added = applyGoalReflection(goal.id, type, content);
        if (!added) return `Couldn't save that reflection. Want to try again?`;
        await persistGoalRecord(added.goal);
        return formatReflectionAdded(goal, type, content);
      }),
    }),
  };
}

export default createGoalManagementTools;

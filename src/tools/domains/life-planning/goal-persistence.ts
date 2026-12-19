/**
 * Durable persistence helpers for Jordan's goal-management cache.
 *
 * Bridges the in-memory Goal / LifePortfolio caches in goal-management.ts with
 * LifeDataStore so goals, progress updates, milestones, reflections, and
 * life-portfolio satisfaction scores survive worker restarts and separate calls.
 */

import {
  getLifeDataStore,
  type CategorySatisfaction,
  type LifeGoal as StoredGoal,
  type LifeGoalCategory,
  type LifePortfolio as StoredPortfolio,
} from '../../../services/stores/life-data-store.js';
import { getLogger } from '../../utils/tool-helpers.js';
import type {
  Goal,
  GoalCategory,
  GoalMilestone,
  GoalReflection,
  LifePortfolio,
  PortfolioCategory,
} from './goal-management.js';

type StoredGoalRecord = StoredGoal & {
  milestones?: GoalMilestone[];
  reflections?: GoalReflection[];
  parentGoalId?: string;
};

const ALL_CATEGORIES: readonly GoalCategory[] = [
  'career',
  'financial',
  'health',
  'relationships',
  'personal-growth',
  'home',
  'travel',
  'giving',
  'fun',
];

function hydrateGoalRecord(stored: StoredGoalRecord): Goal {
  return {
    ...stored,
    milestones: Array.isArray(stored.milestones) ? stored.milestones : [],
    reflections: Array.isArray(stored.reflections) ? stored.reflections : [],
  };
}

function hydratePortfolioRecord(
  userId: string,
  stored: StoredPortfolio,
  userGoals: Goal[]
): LifePortfolio {
  const categories = {} as Record<GoalCategory, PortfolioCategory>;
  for (const cat of ALL_CATEGORIES) {
    const entry = stored.categories?.[cat];
    categories[cat] = {
      category: cat,
      satisfaction: entry?.satisfaction ?? 5,
      focus: entry?.focus ?? 'maintain',
      notes: entry?.notes,
      goals: userGoals.filter((g) => g.category === cat),
    };
  }
  return {
    userId,
    categories,
    overallScore: stored.overallScore ?? 5,
    lastReviewDate: stored.lastReviewDate,
    nextReviewDate: stored.nextReviewDate,
  };
}

function serializePortfolioRecord(portfolio: LifePortfolio): StoredPortfolio {
  const categories = {} as Record<LifeGoalCategory, CategorySatisfaction>;
  for (const cat of ALL_CATEGORIES) {
    const entry = portfolio.categories[cat];
    categories[cat] = {
      satisfaction: entry?.satisfaction ?? 5,
      focus: entry?.focus ?? 'maintain',
      notes: entry?.notes,
    };
  }
  return {
    userId: portfolio.userId,
    categories,
    overallScore: portfolio.overallScore,
    lastReviewDate: portfolio.lastReviewDate,
    nextReviewDate: portfolio.nextReviewDate,
  };
}

export async function hydrateUserGoalCache(
  userId: string,
  goals: Map<string, Goal>,
  portfolios: Map<string, LifePortfolio>,
  hydratedUsers: Set<string>
): Promise<void> {
  if (hydratedUsers.has(userId)) return;
  try {
    const store = getLifeDataStore();
    const [storedGoals, storedPortfolio] = await Promise.all([
      store.getGoals(userId),
      store.getPortfolio(userId),
    ]);
    for (const stored of storedGoals) {
      if (!goals.has(stored.id)) {
        goals.set(stored.id, hydrateGoalRecord(stored));
      }
    }
    if (storedPortfolio && !portfolios.has(userId)) {
      const userGoals = Array.from(goals.values()).filter((g) => g.userId === userId);
      portfolios.set(userId, hydratePortfolioRecord(userId, storedPortfolio, userGoals));
    }
    hydratedUsers.add(userId);
  } catch (error) {
    getLogger().warn({ error, userId }, 'Failed to hydrate goals from store');
  }
}

export async function persistGoalRecord(goal: Goal): Promise<void> {
  try {
    const store = getLifeDataStore();
    await store.saveGoal(goal.userId, goal);
  } catch (error) {
    getLogger().warn({ error, goalId: goal.id }, 'Failed to persist goal to store');
  }
}

export async function persistPortfolioRecord(portfolio: LifePortfolio): Promise<void> {
  try {
    const store = getLifeDataStore();
    await store.savePortfolio(portfolio.userId, serializePortfolioRecord(portfolio));
  } catch (error) {
    getLogger().warn(
      { error, userId: portfolio.userId },
      'Failed to persist life portfolio to store'
    );
  }
}

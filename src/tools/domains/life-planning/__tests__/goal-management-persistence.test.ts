/**
 * Cold-start durability tests for goal-management.ts: goals, progress updates,
 * milestones, reflections, and life-portfolio scores must survive cache clearing
 * (worker restarts / separate calls) via LifeDataStore hydration and writes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const persistedGoals = new Map<string, Map<string, Record<string, unknown>>>();
const persistedPortfolios = new Map<string, Record<string, unknown>>();

const mockStore = {
  getGoals: vi.fn(async (userId: string) =>
    Array.from(persistedGoals.get(userId)?.values() ?? []).map((g) => ({ ...g }))
  ),
  saveGoal: vi.fn(async (userId: string, goal: Record<string, unknown>) => {
    let bucket = persistedGoals.get(userId);
    if (!bucket) {
      bucket = new Map();
      persistedGoals.set(userId, bucket);
    }
    bucket.set(String(goal.id), structuredClone(goal));
  }),
  getPortfolio: vi.fn(async (userId: string) => {
    const p = persistedPortfolios.get(userId);
    return p ? structuredClone(p) : undefined;
  }),
  savePortfolio: vi.fn(async (userId: string, portfolio: Record<string, unknown>) => {
    persistedPortfolios.set(userId, structuredClone(portfolio));
  }),
};

vi.mock('../../../../services/stores/life-data-store.js', () => ({
  getLifeDataStore: () => mockStore,
}));

import {
  addGoalMilestone,
  addGoalReflection,
  clearGoalCacheForTesting,
  createGoal,
  getOrCreatePortfolio,
  hydrateUserGoals,
  updateGoalProgress,
  updatePortfolioSatisfaction,
} from '../goal-management.js';

describe('goal-management durable persistence across restarts', () => {
  beforeEach(() => {
    persistedGoals.clear();
    persistedPortfolios.clear();
    clearGoalCacheForTesting();
    vi.clearAllMocks();
  });

  it('persists progress, milestones, and reflections and hydrates them after cache clear', async () => {
    const userId = 'durable-user-1';
    const created = await createGoal(userId, 'Run a half marathon', 'health', 'quarterly');
    expect(mockStore.saveGoal).toHaveBeenCalledTimes(1);

    const updated = updateGoalProgress(created.id, 45);
    expect(updated?.progressPercent).toBe(45);
    const milestone = addGoalMilestone(created.id, 'Complete 10K training run');
    expect(milestone?.title).toBe('Complete 10K training run');
    const reflection = addGoalReflection(created.id, 'celebration', 'Hit 8 miles without stopping');
    expect(reflection?.content).toBe('Hit 8 miles without stopping');

    // Simulate a new worker process / next call with empty in-memory maps.
    clearGoalCacheForTesting();

    const hydrated = await hydrateUserGoals(userId);
    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]?.id).toBe(created.id);
    expect(hydrated[0]?.progressPercent).toBe(45);
    expect(hydrated[0]?.milestones.map((m) => m.title)).toContain('Complete 10K training run');
    expect(hydrated[0]?.reflections.map((r) => r.content)).toContain(
      'Hit 8 miles without stopping'
    );
  });

  it('persists life portfolio satisfaction updates across cache clear', async () => {
    const userId = 'durable-user-2';
    updatePortfolioSatisfaction(userId, 'health', 8, 'improve');
    expect(mockStore.savePortfolio).toHaveBeenCalledTimes(1);

    clearGoalCacheForTesting();
    await hydrateUserGoals(userId);

    const hydratedPortfolio = getOrCreatePortfolio(userId);
    expect(hydratedPortfolio.categories.health.satisfaction).toBe(8);
    expect(hydratedPortfolio.categories.health.focus).toBe('improve');
  });
});

/**
 * Cold-start durability tests for goal-management.ts: goals, progress updates,
 * milestones, reflections, and life-portfolio scores must survive a full module
 * reload (worker restart / separate calls) via LifeDataStore hydration and writes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const persistedGoals = new Map<string, Map<string, Record<string, unknown>>>();
const persistedPortfolios = new Map<string, Record<string, unknown>>();

const mockStore = {
  getGoals: vi.fn(async (userId: string) =>
    Array.from(persistedGoals.get(userId)?.values() ?? []).map((g) => structuredClone(g))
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

// The tools act for the caller in the run context, never an id in the arguments (#4921).
const toolCtx = (userId: string) => ({ ctx: { userData: { userId } } }) as never;

describe('goal-management durable persistence across restarts', () => {
  beforeEach(() => {
    persistedGoals.clear();
    persistedPortfolios.clear();
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('persists progress, milestones, and reflections across a cold worker restart', async () => {
    const userId = 'durable-user-1';
    const firstWorker = await import('../goal-management.js');
    const created = await firstWorker.createGoal(
      userId,
      'Run a half marathon',
      'health',
      'quarterly'
    );
    expect(mockStore.saveGoal).toHaveBeenCalledTimes(1);

    const tools1 = firstWorker.createGoalManagementTools();

    mockStore.saveGoal.mockClear();
    await tools1.updateGoalProgress.execute(
      { goalTitle: 'half marathon', progressPercent: 45 },
      toolCtx(userId)
    );
    expect(mockStore.saveGoal).toHaveBeenCalledTimes(1);

    mockStore.saveGoal.mockClear();
    await tools1.addGoalMilestone.execute(
      { goalTitle: 'half marathon', milestoneTitle: 'Complete 10K training run' },
      toolCtx(userId)
    );
    expect(mockStore.saveGoal).toHaveBeenCalledTimes(1);

    mockStore.saveGoal.mockClear();
    await tools1.addGoalReflection.execute(
      {
        goalTitle: 'half marathon',
        type: 'celebration',
        content: 'Hit 8 miles without stopping',
      },
      toolCtx(userId)
    );
    expect(mockStore.saveGoal).toHaveBeenCalledTimes(1);

    // Simulate a fresh worker process with empty in-memory caches.
    vi.resetModules();
    const secondWorker = await import('../goal-management.js');
    const tools2 = secondWorker.createGoalManagementTools();

    const summary = await tools2.getGoalsSummary.execute(
      { category: 'all', timeframe: 'all' },
      toolCtx(userId)
    );
    expect(summary).toContain(created.title);
    expect(summary).toContain('45%');

    const review = await tools2.runQuarterlyReview.execute({}, toolCtx(userId));
    expect(review).toContain('Run a half marathon (45%)');

    const saved = persistedGoals.get(userId)?.get(created.id);
    expect(saved?.progressPercent).toBe(45);
    expect((saved?.milestones as Array<{ title: string }>).map((m) => m.title)).toContain(
      'Complete 10K training run'
    );
    expect((saved?.reflections as Array<{ content: string }>).map((r) => r.content)).toContain(
      'Hit 8 miles without stopping'
    );
  });

  it('persists life portfolio satisfaction updates across a cold worker restart', async () => {
    const userId = 'durable-user-2';
    const firstWorker = await import('../goal-management.js');
    const tools1 = firstWorker.createGoalManagementTools();

    await tools1.updatePortfolioSatisfaction.execute(
      { category: 'health', satisfaction: 8, focus: 'improve' },
      toolCtx(userId)
    );
    expect(mockStore.savePortfolio).toHaveBeenCalledTimes(1);

    vi.resetModules();
    const secondWorker = await import('../goal-management.js');
    const tools2 = secondWorker.createGoalManagementTools();

    const portfolioView = await tools2.getLifePortfolio.execute({}, toolCtx(userId));
    expect(portfolioView).toContain('8/10');
  });
});

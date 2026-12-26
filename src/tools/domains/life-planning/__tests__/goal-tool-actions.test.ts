/**
 * GOAL_TOOL_ACTIONS: the registered manageGoal, goalsSummary and lifePortfolio tools run every
 * action their descriptions name; with the flag off they run only their one handler, as before.
 * All ids and goals are fictional.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const persistedGoals = new Map<string, Map<string, Record<string, unknown>>>();
const persistedPortfolios = new Map<string, Record<string, unknown>>();

const mockStore = {
  getGoals: vi.fn(async (userId: string) =>
    Array.from(persistedGoals.get(userId)?.values() ?? []).map((g) => structuredClone(g))
  ),
  saveGoal: vi.fn(async (userId: string, goal: Record<string, unknown>) => {
    const bucket = persistedGoals.get(userId) ?? new Map<string, Record<string, unknown>>();
    bucket.set(String(goal.id), structuredClone(goal));
    persistedGoals.set(userId, bucket);
  }),
  getPortfolio: vi.fn(async (userId: string) => {
    const p = persistedPortfolios.get(userId);
    return p ? structuredClone(p) : null;
  }),
  savePortfolio: vi.fn(async (userId: string, portfolio: Record<string, unknown>) => {
    persistedPortfolios.set(userId, structuredClone(portfolio));
  }),
};

vi.mock('../../../../services/stores/life-data-store.js', () => ({
  getLifeDataStore: () => mockStore,
}));

const USER = 'user-ana';
const asRun = (userId: string): never => {
  const opts = { ctx: { userData: { userId } } };
  return opts as never;
};
const run = asRun(USER);

interface BuiltTool {
  parameters: { shape: Record<string, unknown> };
  execute: (args: Record<string, unknown>, opts: never) => Promise<unknown>;
}

/** The registered goal tools as the registry builds them for USER's session. */
async function registered(): Promise<Record<string, BuiltTool>> {
  vi.resetModules();
  // A fresh module graph has a fresh tool-factory port: install it as the setup file does.
  (await import('../../../adapters/livekit-tool.js')).installLiveKitToolFactory();
  const { getGoalManagementToolDefinitions } = await import('../index.js');
  const ctx = { userId: USER };
  return Object.fromEntries(
    getGoalManagementToolDefinitions().map((d) => [
      d.id,
      d.create(ctx as never) as unknown as BuiltTool,
    ])
  );
}

/** The handlers the registered tools should reach, built for the same user. */
async function handlers(): Promise<Record<string, BuiltTool>> {
  const { createGoalManagementTools } = await import('../goal-management.js');
  return createGoalManagementTools({ userId: USER }) as unknown as Record<string, BuiltTool>;
}

const savedGoal = () => [...(persistedGoals.get(USER)?.values() ?? [])][0] ?? {};
const PAINT = { title: 'Learn to paint', category: 'fun', timeframe: 'annual' };

beforeEach(() => {
  persistedGoals.clear();
  persistedPortfolios.clear();
  vi.clearAllMocks();
});
afterEach(() => vi.unstubAllEnvs());

describe('GOAL_TOOL_ACTIONS off: unchanged', () => {
  it('manageGoal takes createGoal’s arguments, no action, and creates', async () => {
    const tools = await registered();
    expect(Object.keys(tools.manageGoal.parameters.shape)).not.toContain('action');
    await tools.manageGoal.execute(PAINT, run);
    expect(savedGoal().title).toBe('Learn to paint');
  });

  it('goalsSummary and lifePortfolio take no action either', async () => {
    const tools = await registered();
    expect(Object.keys(tools.goalsSummary.parameters.shape)).not.toContain('action');
    expect(Object.keys(tools.lifePortfolio.parameters.shape)).toEqual([]);
  });
});

describe('GOAL_TOOL_ACTIONS on', () => {
  beforeEach(() => vi.stubEnv('GOAL_TOOL_ACTIONS', 'on'));

  it('each tool offers exactly the actions its description names', async () => {
    const tools = await registered();
    const actions = (name: string) =>
      (tools[name].parameters.shape.action as { options: string[] }).options;
    expect(actions('manageGoal')).toEqual(['create', 'progress', 'milestone', 'reflect']);
    expect(actions('goalsSummary')).toEqual(['list', 'ideas', 'review']);
    expect(actions('lifePortfolio')).toEqual(['view', 'update']);
  });

  it('manageGoal create stores the goal', async () => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...PAINT }, run);
    expect(savedGoal().title).toBe('Learn to paint');
  });

  it('manageGoal progress updates that goal, not a new one', async () => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...PAINT }, run);
    expect(savedGoal().progressPercent).toBe(0);
    await tools.manageGoal.execute(
      { action: 'progress', goalTitle: 'paint', progressPercent: 40 },
      run
    );
    expect(persistedGoals.get(USER)?.size).toBe(1);
    expect(savedGoal().progressPercent).toBe(40);
  });

  it('manageGoal milestone adds the milestone to that goal', async () => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...PAINT }, run);
    await tools.manageGoal.execute(
      { action: 'milestone', goalTitle: 'paint', milestoneTitle: 'Buy brushes' },
      run
    );
    const milestones = savedGoal().milestones as Array<{ title: string }>;
    expect(milestones.map((m) => m.title)).toContain('Buy brushes');
  });

  it('manageGoal reflect adds the reflection to that goal', async () => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...PAINT }, run);
    await tools.manageGoal.execute(
      { action: 'reflect', goalTitle: 'paint', type: 'lesson', content: 'Mornings work best' },
      run
    );
    const reflections = savedGoal().reflections as Array<{ content: string }>;
    expect(reflections.map((r) => r.content)).toContain('Mornings work best');
  });

  it('goalsSummary list names the caller’s goals', async () => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...PAINT }, run);
    expect(String(await tools.goalsSummary.execute({ action: 'list' }, run))).toContain(
      'Learn to paint'
    );
  });

  it('goalsSummary ideas and review run their own handlers', async () => {
    const tools = await registered();
    const h = await handlers();
    const ideas = await tools.goalsSummary.execute({ action: 'ideas', category: 'health' }, run);
    expect(ideas).toBe(await h.getGoalIdeas.execute({ category: 'health' }, run));
    expect(ideas).not.toBe(await tools.goalsSummary.execute({ action: 'list' }, run));
    const review = await tools.goalsSummary.execute({ action: 'review' }, run);
    expect(review).toBe(await h.runQuarterlyReview.execute({}, run));
  });

  it('lifePortfolio view shows the portfolio and update stores the rating', async () => {
    const tools = await registered();
    const h = await handlers();
    expect(await tools.lifePortfolio.execute({ action: 'view' }, run)).toBe(
      await h.getLifePortfolio.execute({}, run)
    );
    expect(mockStore.savePortfolio).not.toHaveBeenCalled();
    await tools.lifePortfolio.execute(
      { action: 'update', category: 'health', satisfaction: 6 },
      run
    );
    expect(mockStore.savePortfolio.mock.calls.map((c) => c[0])).toEqual([USER]);
    expect(JSON.stringify(persistedPortfolios.get(USER))).toContain('"satisfaction":6');
  });

  it('an action missing what it needs says what, and stores nothing', async () => {
    const tools = await registered();
    const reply = String(await tools.manageGoal.execute({ action: 'progress' }, run));
    expect(reply).toContain('goalTitle');
    expect(reply.startsWith('Not done')).toBe(true);
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
  });

  it('fields a strict schema sends as null are ignored', async () => {
    const tools = await registered();
    await tools.manageGoal.execute(
      { action: 'create', ...PAINT, goalTitle: null, milestoneTitle: null, content: null },
      run
    );
    expect(savedGoal().title).toBe('Learn to paint');
  });

  it('still acts only for the session’s caller', async () => {
    vi.resetModules();
    (await import('../../../adapters/livekit-tool.js')).installLiveKitToolFactory();
    const { getGoalManagementToolDefinitions } = await import('../index.js');
    const def = getGoalManagementToolDefinitions().find((d) => d.id === 'manageGoal');
    const unbuilt = { userId: '' };
    const manageGoal = def?.create(unbuilt as never) as unknown as BuiltTool;
    const noAccount = asRun('anon:visit-41');
    expect(await manageGoal.execute({ action: 'create', ...PAINT }, noAccount)).toBe(
      "I can keep track of goals once I know it's you."
    );
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
  });
});

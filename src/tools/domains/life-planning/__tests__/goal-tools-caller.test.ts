/**
 * The goal tools act for the caller in the tool run context, never for an id the model
 * names, and never for a shared 'default' bucket (#4921). All ids and goals are fictional.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const withUserData = (userData: Record<string, unknown> | undefined): never => {
  const run = { ctx: { userData } };
  return run as never;
};
const caller = (userId: string) => withUserData({ userId });

type Tools = Record<string, { execute: (args: unknown, opts: never) => Promise<unknown> }>;
/** `built` is the ctx the tool registry builds the tools with; absent for a persona's own set. */
async function freshTools(built?: { userId: string }): Promise<Tools> {
  vi.resetModules();
  const mod = await import('../goal-management.js');
  return mod.createGoalManagementTools(built) as unknown as Tools;
}
const NO_RUN = undefined as never;

const ARGS: Record<string, Record<string, unknown>> = {
  createGoal: { title: 'Learn to paint', category: 'fun', timeframe: 'annual' },
  updateGoalProgress: { goalTitle: 'paint', progressPercent: 10 },
  getGoalsSummary: { category: 'all', timeframe: 'all' },
  addGoalMilestone: { goalTitle: 'paint', milestoneTitle: 'Buy brushes' },
  getLifePortfolio: {},
  updatePortfolioSatisfaction: { category: 'fun', satisfaction: 6 },
  runQuarterlyReview: {},
  addGoalReflection: { goalTitle: 'paint', type: 'check-in', content: 'Started today' },
};
const TOOL_NAMES = Object.keys(ARGS);

/** The fixed, spoken-safe line a goal tool says when there's no account. */
const REFUSAL = "I can keep track of goals once I know it's you.";

const NO_ACCOUNT: Array<[string, Record<string, unknown> | undefined]> = [
  ['no user data', undefined],
  ['no user id', {}],
  ['a blank id', { userId: '' }],
  ["the 'default' bucket", { userId: 'default' }],
  ["the 'anonymous' bucket", { userId: 'anonymous' }],
  ['a per-session anon id', { userId: 'anon:visit-41' }],
];

const storeCalls = () =>
  mockStore.getGoals.mock.calls.length +
  mockStore.saveGoal.mock.calls.length +
  mockStore.getPortfolio.mock.calls.length +
  mockStore.savePortfolio.mock.calls.length;

describe('goal tools act only for the caller in the run context (#4921)', () => {
  beforeEach(() => {
    persistedGoals.clear();
    persistedPortfolios.clear();
    vi.clearAllMocks();
  });

  it.each(TOOL_NAMES)('%s has no userId parameter the model could fill', async (name) => {
    const tools = (await freshTools()) as unknown as Record<
      string,
      { parameters: { shape: Record<string, unknown> } }
    >;
    expect(Object.keys(tools[name].parameters.shape)).not.toContain('userId');
  });

  it("two callers' goals stay separate, before and after a cold restart", async () => {
    let tools = await freshTools();
    await tools.createGoal.execute(
      { title: 'Learn to paint', category: 'fun', timeframe: 'annual' },
      caller('user-ana')
    );
    await tools.createGoal.execute(
      { title: 'Run a 10K', category: 'health', timeframe: 'quarterly' },
      caller('user-ben')
    );
    expect(mockStore.saveGoal.mock.calls.map((c) => c[0]).sort()).toEqual(['user-ana', 'user-ben']);

    const expectSeparate = async (t: Tools) => {
      const ana = String(await t.getGoalsSummary.execute(ARGS.getGoalsSummary, caller('user-ana')));
      const ben = String(await t.getGoalsSummary.execute(ARGS.getGoalsSummary, caller('user-ben')));
      expect(ana).toContain('Learn to paint');
      expect(ana).not.toContain('Run a 10K');
      expect(ben).toContain('Run a 10K');
      expect(ben).not.toContain('Learn to paint');
    };
    await expectSeparate(tools);
    tools = await freshTools();
    await expectSeparate(tools);
  });

  it("one caller's portfolio score does not reach another caller", async () => {
    const tools = await freshTools();
    await tools.updatePortfolioSatisfaction.execute(
      { category: 'fun', satisfaction: 9 },
      caller('user-ana')
    );
    expect(mockStore.savePortfolio.mock.calls.map((c) => c[0])).toEqual(['user-ana']);
    const ben = String(await tools.getLifePortfolio.execute({}, caller('user-ben')));
    expect(ben).not.toContain('9/10');
  });

  describe.each(NO_ACCOUNT)('with %s', (_label, userData) => {
    it.each(TOOL_NAMES)('%s refuses, reads nothing and stores nothing', async (name) => {
      const tools = await freshTools();
      const reply = await tools[name].execute(ARGS[name], withUserData(userData));
      expect(reply).toBe(REFUSAL);
      expect(storeCalls()).toBe(0);
    });
  });

  it('a userId the model puts in the arguments is ignored on write', async () => {
    const tools = await freshTools();
    await tools.createGoal.execute({ ...ARGS.createGoal, userId: 'user-ben' }, caller('user-ana'));
    expect(mockStore.saveGoal.mock.calls.map((c) => c[0])).toEqual(['user-ana']);
    expect(persistedGoals.has('user-ben')).toBe(false);
  });

  it('a userId the model puts in the arguments is ignored on read', async () => {
    persistedGoals.set(
      'user-ben',
      new Map([
        [
          'g-ben',
          {
            id: 'g-ben',
            userId: 'user-ben',
            title: 'Run a 10K',
            status: 'in-progress',
            progressPercent: 20,
            category: 'health',
            timeframe: 'quarterly',
            milestones: [],
            reflections: [],
          },
        ],
      ])
    );
    const tools = await freshTools();
    const ana = String(
      await tools.getGoalsSummary.execute(
        { ...ARGS.getGoalsSummary, userId: 'user-ben' },
        caller('user-ana')
      )
    );
    expect(ana).not.toContain('Run a 10K');
    expect(mockStore.getGoals.mock.calls.map((c) => c[0])).toEqual(['user-ana']);
  });

  describe('the user is resolved as the registry userId guard resolves it', () => {
    const savedFor = () => mockStore.saveGoal.mock.calls.map((c) => c[0]);

    it('build ctx only: acts for the build user', async () => {
      const tools = await freshTools({ userId: 'user-ana' });
      await tools.createGoal.execute(ARGS.createGoal, NO_RUN);
      expect(savedFor()).toEqual(['user-ana']);
      const ana = String(await tools.getGoalsSummary.execute(ARGS.getGoalsSummary, NO_RUN));
      expect(ana).toContain('Learn to paint');
    });

    it('run context only, under a shared build ctx: acts for the run user', async () => {
      const tools = await freshTools({ userId: 'shared' });
      await tools.createGoal.execute(ARGS.createGoal, caller('user-ana'));
      expect(savedFor()).toEqual(['user-ana']);
    });

    it('build ctx and run context agree: acts for that user', async () => {
      const tools = await freshTools({ userId: 'user-ana' });
      await tools.createGoal.execute(ARGS.createGoal, caller('user-ana'));
      expect(savedFor()).toEqual(['user-ana']);
    });

    it.each(TOOL_NAMES)(
      'neither names an account: %s refuses, reads nothing and stores nothing',
      async (name) => {
        const tools = await freshTools({ userId: 'default' });
        expect(await tools[name].execute(ARGS[name], NO_RUN)).toBe(REFUSAL);
        expect(storeCalls()).toBe(0);
      }
    );

    it('build ctx and run context name different users: the build user wins, as in the guard', async () => {
      const { trustedUserId } = await import('../../../registry/user-id-guard.js');
      expect(trustedUserId({ userId: 'user-ana' }, caller('user-ben'))).toBe('user-ana');
      const tools = await freshTools({ userId: 'user-ana' });
      await tools.createGoal.execute(ARGS.createGoal, caller('user-ben'));
      expect(savedFor()).toEqual(['user-ana']);
      expect(persistedGoals.has('user-ben')).toBe(false);
    });
  });
});

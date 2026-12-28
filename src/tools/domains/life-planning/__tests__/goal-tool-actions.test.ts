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

/** Calls and users nothing personal is kept from, and calls with crisis risk. */
const held = { calls: new Set<string>(), users: new Set<string>(), risk: new Set<string>() };
vi.mock('../../../../utils/minor-care.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/minor-care.js')>()),
  writeHeld: (userId: string | undefined, sessionId?: string) =>
    (!!sessionId && held.calls.has(sessionId)) || (!!userId && held.users.has(userId)),
}));
vi.mock('../../../../services/safety/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../services/safety/index.js')>()),
  crisisRiskThisCall: (sessionId: string) => held.risk.has(sessionId),
}));

const USER = 'user-ana';
const SESSION = 'session-goal-6333';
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
async function registered(
  sessionId: string | undefined = SESSION
): Promise<Record<string, BuiltTool>> {
  vi.resetModules();
  // A fresh module graph has a fresh tool-factory port: install it as the setup file does.
  (await import('../../../adapters/livekit-tool.js')).installLiveKitToolFactory();
  const { getGoalManagementToolDefinitions } = await import('../index.js');
  const ctx = { userId: USER, sessionId };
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
  for (const set of Object.values(held)) set.clear();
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

  it.each([
    ['crisis risk', (id: string) => held.risk.add(id)],
    ['a care hold', (id: string) => held.calls.add(id)],
  ])(
    'manageGoal, built with no session, creates no goal with %s on the live call',
    async (_l, holdIt) => {
      const tools = await registered(undefined);
      const { noteLiveSession } = await import('../../../registry/live-session.js');
      const session = {};
      const release = noteLiveSession(session, 'session-live-off');
      holdIt('session-live-off');
      const live = { ctx: { userData: { userId: USER }, session } };
      const reply = await tools.manageGoal.execute(PAINT, live as never);
      release();
      expect(String(reply).startsWith('Not saved: nothing personal')).toBe(true);
      expect(mockStore.saveGoal).not.toHaveBeenCalled();
    }
  );

  it('manageGoal keeps createGoal’s description', async () => {
    const tools = await registered();
    const own = (await handlers()).createGoal as unknown as { description: string };
    expect((tools.manageGoal as unknown as { description: string }).description).toBe(
      own.description
    );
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
    const progress = { action: 'progress', goalTitle: 'paint', progressPercent: 40 };
    expect(await manageGoal.execute(progress, noAccount)).toBe(
      "I can keep track of goals once I know it's you."
    );
    expect(mockStore.getGoals).not.toHaveBeenCalled();
  });
});

describe('GOAL_TOOL_ACTIONS on: a write lands on one goal the caller named', () => {
  beforeEach(() => vi.stubEnv('GOAL_TOOL_ACTIONS', 'on'));

  const BRUNCH = { title: 'Brunch club', category: 'relationships', timeframe: 'annual' };
  const MARATHON = { title: 'Run a marathon', category: 'health', timeframe: 'annual' };

  /** USER's goals by title, as stored. */
  const stored = () =>
    Object.fromEntries(
      [...(persistedGoals.get(USER)?.values() ?? [])].map((g) => [String(g.title), g])
    );

  async function twoGoals(): Promise<Record<string, BuiltTool>> {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...BRUNCH }, run);
    await tools.manageGoal.execute({ action: 'create', ...MARATHON }, run);
    mockStore.saveGoal.mockClear();
    return tools;
  }

  it.each([
    ['"run", in both titles', { goalTitle: 'run', status: 'abandoned' }, 'more than one goal'],
    ['an empty title', { goalTitle: '', status: 'abandoned' }, 'which goal?'],
    ['a blank title', { goalTitle: '   ', progressPercent: 40 }, 'which goal?'],
    ['no goal of that name', { goalTitle: 'guitar', progressPercent: 40 }, 'no goal matches'],
  ])('progress with %s asks which goal and changes none', async (_label, args, says) => {
    const tools = await twoGoals();
    const reply = String(await tools.manageGoal.execute({ action: 'progress', ...args }, run));
    expect(reply).toContain(says);
    expect(reply.startsWith('Not done')).toBe(true);
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
    expect(stored()['Brunch club'].status).toBe(stored()['Run a marathon'].status);
  });

  it('reflect with "run" saves the note on neither goal', async () => {
    const tools = await twoGoals();
    const reply = String(
      await tools.manageGoal.execute(
        { action: 'reflect', goalTitle: 'run', type: 'lesson', content: 'Slow miles count' },
        run
      )
    );
    expect(reply).toContain('more than one goal');
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
  });

  it('milestone with "run" adds it to neither goal', async () => {
    const tools = await twoGoals();
    await tools.manageGoal.execute(
      { action: 'milestone', goalTitle: 'run', milestoneTitle: 'First 10k' },
      run
    );
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
  });

  it('one goal the words match gets the progress, not the first goal', async () => {
    const tools = await twoGoals();
    await tools.manageGoal.execute(
      { action: 'progress', goalTitle: 'marathon', progressPercent: 40 },
      run
    );
    expect(stored()['Run a marathon'].progressPercent).toBe(40);
    expect(stored()['Brunch club'].progressPercent).toBe(0);
  });

  it('abandoning on a partial title asks to confirm; the full title abandons only that goal', async () => {
    const tools = await twoGoals();
    const ask = String(
      await tools.manageGoal.execute(
        { action: 'progress', goalTitle: 'marathon', status: 'abandoned' },
        run
      )
    );
    expect(ask).toContain('would abandon "Run a marathon"');
    expect(mockStore.saveGoal).not.toHaveBeenCalled();

    await tools.manageGoal.execute(
      { action: 'progress', goalTitle: 'run a marathon', status: 'abandoned' },
      run
    );
    expect(stored()['Run a marathon'].status).toBe('abandoned');
    expect(stored()['Brunch club'].status).not.toBe('abandoned');
  });

  it("a title inside an earlier goal's title asks, since the handler would find the other goal", async () => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...MARATHON }, run);
    await tools.manageGoal.execute({ action: 'create', ...MARATHON, title: 'Run' }, run);
    mockStore.saveGoal.mockClear();
    const reply = String(
      await tools.manageGoal.execute(
        { action: 'progress', goalTitle: 'Run', progressPercent: 40 },
        run
      )
    );
    expect(reply).toContain("can't be told apart");
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
  });

  it('nulls for the arguments of the other actions are dropped, and progress runs', async () => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...PAINT }, run);
    await tools.manageGoal.execute(
      {
        action: 'progress',
        goalTitle: 'paint',
        progressPercent: 40,
        currentValue: null,
        status: null,
        title: null,
        milestoneTitle: null,
        type: null,
      },
      run
    );
    expect(savedGoal().progressPercent).toBe(40);
  });

  it('an action the tool does not have runs nothing', async () => {
    const tools = await registered();
    const reply = String(await tools.manageGoal.execute({ action: 'delete', ...PAINT }, run));
    expect(reply).toBe('Pick one of: create, progress, milestone, reflect.');
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
  });
});

describe('GOAL_TOOL_ACTIONS on: a call nothing personal is kept from', () => {
  beforeEach(() => vi.stubEnv('GOAL_TOOL_ACTIONS', 'on'));

  it.each([
    ['a care or crisis hold on the call', () => held.calls.add(SESSION)],
    ['crisis risk on the call', () => held.risk.add(SESSION)],
    ['a held user', () => held.users.add(USER)],
  ])('%s: create, progress and the portfolio update store nothing', async (_label, holdIt) => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...PAINT }, run);
    mockStore.saveGoal.mockClear();
    holdIt();

    const replies = [
      await tools.manageGoal.execute({ action: 'create', ...PAINT, title: 'Learn piano' }, run),
      await tools.manageGoal.execute(
        { action: 'progress', goalTitle: 'paint', progressPercent: 40 },
        run
      ),
      await tools.lifePortfolio.execute(
        { action: 'update', category: 'health', satisfaction: 6 },
        run
      ),
    ];
    expect(replies.every((r) => String(r).startsWith('Not saved: nothing personal'))).toBe(true);
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
    expect(mockStore.savePortfolio).not.toHaveBeenCalled();
    expect(savedGoal().progressPercent).toBe(0);
  });

  /** manageGoal create, the tool built with no session, with `holdIt` on the live call it runs in. */
  async function createOnLiveCall(holdIt: (id: string) => void): Promise<string> {
    const tools = await registered(undefined);
    const { noteLiveSession } = await import('../../../registry/live-session.js');
    const session = {};
    const release = noteLiveSession(session, 'session-live-6333');
    holdIt('session-live-6333');
    const live = { ctx: { userData: { userId: USER }, session } };
    const reply = await tools.manageGoal.execute({ action: 'create', ...PAINT }, live as never);
    release();
    return String(reply);
  }

  it('crisis risk on the live call, tool built with no session: nothing is stored, no crisis words', async () => {
    const reply = await createOnLiveCall((id) => held.risk.add(id));
    expect(reply.startsWith('Not saved: nothing personal')).toBe(true);
    expect(reply).not.toMatch(/crisis|988|risk|hold/i);
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
  });

  it('a care hold on the live call, tool built with no session: nothing is stored, no crisis words', async () => {
    const reply = await createOnLiveCall((id) => held.calls.add(id));
    expect(reply.startsWith('Not saved: nothing personal')).toBe(true);
    expect(reply).not.toMatch(/crisis|988|risk|hold/i);
    expect(mockStore.saveGoal).not.toHaveBeenCalled();
  });

  it('reading still works on a held call', async () => {
    const tools = await registered();
    await tools.manageGoal.execute({ action: 'create', ...PAINT }, run);
    held.calls.add(SESSION);
    expect(String(await tools.goalsSummary.execute({ action: 'list' }, run))).toContain(
      'Learn to paint'
    );
  });
});

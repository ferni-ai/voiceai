/**
 * REMINDER_ASK_FOR_TIME (#3958): a reminder asked for without a time is held for the call, Ferni
 * asks when, and the caller's answer completes it. Never saved without a time the caller said.
 *
 * Prod, 30 days to 2026-12-26: setReminder ran 7 times and saved nothing; 5 of those had no time
 * and the request was dropped.
 */
process.env.TZ = 'UTC';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  reminders: [] as Array<Record<string, unknown>>,
  /** Sessions with a crisis or care hold (writeHeld). */
  heldCalls: new Set<string>(),
  /** Sessions with crisis risk noted (crisisRiskThisCall). */
  riskCalls: new Set<string>(),
  /** Users held (writeHeld). */
  heldUsers: new Set<string>(),
}));

vi.mock('../../../../utils/safe-logger.js', () => {
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return {
    getLogger: () => ({ ...logger, child: vi.fn(() => logger) }),
    createLogger: () => ({ ...logger, child: vi.fn(() => logger) }),
  };
});
vi.mock('@livekit/agents', () => ({
  llm: { tool: vi.fn((config) => config) },
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../../services/scheduling/reminder-scheduler.js', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../../../../services/scheduling/reminder-scheduler.js')
  >()),
  createReminder: vi.fn(async (params: Record<string, unknown>) => {
    store.reminders.push(params);
    return { id: `rem-test-${store.reminders.length}`, ...params };
  }),
  cancelReminder: vi.fn(async () => true),
}));
vi.mock('../../../../services/superhuman/semantic-intelligence/promise-keeper.js', () => ({
  recordReminderPromise: vi.fn(async () => {}),
}));
vi.mock('../../../../services/outreach/user-reach.js', () => ({ userReach: vi.fn() }));
vi.mock('../../../../utils/minor-care.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/minor-care.js')>()),
  writeHeld: (userId: string | undefined, sessionId?: string) =>
    (!!sessionId && store.heldCalls.has(sessionId)) || (!!userId && store.heldUsers.has(userId)),
}));
vi.mock('../../../../services/safety/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../services/safety/index.js')>()),
  crisisRiskThisCall: (sessionId: string) => store.riskCalls.has(sessionId),
}));
vi.mock('../../../../config/assistant-actions-flag.js', () => ({
  isAssistantActionsReal: () => false,
}));

import type { ToolContext } from '../../../registry/types.js';
import { noteLiveSession } from '../../../registry/live-session.js';
import { reminderTools } from '../reminders.js';
import { NOTHING_TO_SET, holdForTime } from '../reminder-ask-for-time.js';
import { ASK_WHEN } from '../reminder-time-heard.js';

// Tuesday 2026-10-20 14:40 in UTC.
const NOW = new Date('2026-10-20T14:40:00Z');

interface Exec {
  parameters: { safeParse: (v: unknown) => { success: boolean } };
  execute: (args: Record<string, unknown>, opts?: unknown) => Promise<string>;
}

/** A live call whose chat history holds these turns; `said` appends a caller turn. */
function call(...turns: Array<[role: 'user' | 'assistant', text: string]>) {
  const items = turns.map(([role, text]) => ({ type: 'message', role, textContent: text }));
  const opts = { ctx: { session: { history: { items } } } };
  return {
    opts,
    said: (text: string) => items.push({ type: 'message', role: 'user', textContent: text }),
    ferni: (text: string) => items.push({ type: 'message', role: 'assistant', textContent: text }),
  };
}

const SESSION = 'test-session-3958';

function setReminder(sessionId: string | undefined = SESSION): Exec {
  const fields: Partial<ToolContext> = {
    userId: 'test-user-3958',
    agentId: 'ferni',
    sessionId,
  };
  const def = reminderTools.find((d) => d.id === 'setReminder');
  if (!def) throw new Error('setReminder is not registered');
  const tool: unknown = def.create(fields as ToolContext);
  return tool as Exec;
}

/** The saved time as an ISO string (UTC, as the tests run). */
const savedAt = (i = 0) => (store.reminders[i].scheduledFor as Date).toISOString();

/** setReminder's reply while it holds the task and has Ferni ask when. */
const asksWhenHolding = (task: string) =>
  new RegExp(`^Not saved yet: .*holding "${task}"\\. Your next words to them: ask when`);
/** setReminder's reply with no task and nothing held. */
const ASKS_WHAT = /^Not saved: there is no reminder to set\. Ask them what/;
/** How long a held reminder waits (HELD_FOR_MS). */
const FIFTEEN_MINUTES = 15 * 60 * 1000;

/** Nothing is held in this call: a lone time has no task to complete. */
async function nothingHeld(tool: Exec, c: ReturnType<typeof call>): Promise<void> {
  c.said('At five');
  expect(await tool.execute({ when: '5 PM' }, c.opts)).toMatch(ASKS_WHAT);
}

describe('REMINDER_ASK_FOR_TIME on', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    process.env.REMINDER_TIME_FROM_CALLER = 'on';
    process.env.REMINDER_ASK_FOR_TIME = 'on';
    store.reminders.length = 0;
    store.heldCalls.clear();
    store.riskCalls.clear();
    store.heldUsers.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.REMINDER_TIME_FROM_CALLER;
    delete process.env.REMINDER_ASK_FOR_TIME;
  });

  it('no time: holds the reminder, saves nothing, and has Ferni ask when', async () => {
    const { opts } = call(['user', 'Remind me to call the dentist']);

    const said = await setReminder().execute({ message: 'call the dentist' }, opts);

    expect(said).toMatch(asksWhenHolding('call the dentist'));
    expect(store.reminders).toHaveLength(0);
  });

  it("the caller's answer with just a time completes the held reminder", async () => {
    const tool = setReminder();
    const c = call(['user', 'Remind me to call the dentist']);
    const { opts, said, ferni } = c;
    await tool.execute({ message: 'call the dentist' }, opts);
    ferni('Sure, when should I remind you?');
    said('At five');

    const reply = await tool.execute({ when: '5 PM' }, opts);

    expect(reply).toMatch(/^Saved: .*"call the dentist"/);
    expect(store.reminders).toHaveLength(1);
    expect(store.reminders[0].message).toBe('call the dentist');
    expect((store.reminders[0].scheduledFor as Date).toISOString()).toBe(
      '2026-10-20T17:00:00.000Z'
    );
    await nothingHeld(tool, c);
    expect(store.reminders).toHaveLength(1);
  });

  it('the same task said again with a time completes the held one, in its first words', async () => {
    const tool = setReminder();
    const c = call(['user', 'Remind me to call the dentist']);
    const { opts, said } = c;
    await tool.execute({ message: 'call the dentist' }, opts);
    said('Call the dentist in 20 minutes');

    const reply = await tool.execute({ message: 'Call the dentist.', when: 'in 20 minutes' }, opts);

    expect(reply).toMatch(/^Saved:/);
    expect(store.reminders).toHaveLength(1);
    expect(store.reminders[0].message).toBe('call the dentist');
    await nothingHeld(tool, c);
    expect(store.reminders).toHaveLength(1);
  });

  it('a time the caller never said is not saved: it stays held and Ferni asks again', async () => {
    const tool = setReminder();
    const { opts, said } = call(['user', 'Remind me to call the dentist']);
    await tool.execute({ message: 'call the dentist' }, opts);
    said('Tomorrow morning');

    const reply = await tool.execute({ when: 'tomorrow at 9am' }, opts);

    expect(reply).toMatch(asksWhenHolding('call the dentist'));
    expect(store.reminders).toHaveLength(0);
    said('At five');
    expect(await tool.execute({ when: '5 PM' }, opts)).toMatch(/^Saved: .*"call the dentist"/);
  });

  it('a time with nothing held and no task asks what to remind them about', async () => {
    const { opts } = call(['user', 'At five']);

    const reply = await setReminder().execute({ when: '5 PM' }, opts);

    expect(reply).toMatch(ASKS_WHAT);
    expect(store.reminders).toHaveLength(0);
  });

  it('a different task with a time is its own reminder; the held one stays held', async () => {
    const tool = setReminder();
    const { opts, said } = call(['user', 'Remind me to call the dentist']);
    await tool.execute({ message: 'call the dentist' }, opts);
    said('Also remind me to water the plants at 6pm');

    const reply = await tool.execute({ message: 'water the plants', when: '6pm' }, opts);

    expect(reply).toMatch(/^Saved: .*"water the plants"/);
    expect(store.reminders.map((r) => r.message)).toEqual(['water the plants']);
    said('And the dentist one at five');
    expect(await tool.execute({ when: '5 PM' }, opts)).toMatch(/^Saved: .*"call the dentist"/);
    expect(store.reminders.map((r) => r.message)).toEqual(['water the plants', 'call the dentist']);
  });

  it('a held reminder is for its own call only', async () => {
    const tool = setReminder();
    const first = call(['user', 'Remind me to call the dentist']);
    await tool.execute({ message: 'call the dentist' }, first.opts);
    const other = call(['user', 'At five']);

    const reply = await tool.execute({ when: '5 PM' }, other.opts);

    expect(reply).toMatch(ASKS_WHAT);
    expect(store.reminders).toHaveLength(0);
  });

  it('a held reminder lapses after 15 minutes', async () => {
    const tool = setReminder();
    const { opts, said } = call(['user', 'Remind me to call the dentist']);
    await tool.execute({ message: 'call the dentist' }, opts);
    vi.setSystemTime(NOW.getTime() + FIFTEEN_MINUTES + 1);
    said('At five');

    const reply = await tool.execute({ when: '5 PM' }, opts);

    expect(reply).toMatch(ASKS_WHAT);
    expect(store.reminders).toHaveLength(0);
  });

  it('without a live chat history nothing is held: the old ask stands', async () => {
    const reply = await setReminder().execute({ message: 'call the dentist' }, { ctx: {} });

    expect(reply).toBe(ASK_WHEN);
    expect(store.reminders).toHaveLength(0);
  });

  it('a session with no chat history holds nothing either', async () => {
    const tool = setReminder();
    const opts = { ctx: { session: {} } };

    expect(await tool.execute({ message: 'call the dentist' }, opts)).toBe(ASK_WHEN);
    // Nothing held: a lone time later has no task (unchecked times are saved here, as before).
    expect(await tool.execute({ when: '5 PM' }, opts)).toMatch(ASKS_WHAT);
    expect(store.reminders).toHaveLength(0);
  });

  it('"quarter to six" never saves a reminder at 5 PM', async () => {
    const tool = setReminder();
    const { opts, said } = call(['user', 'Remind me to call the dentist']);
    await tool.execute({ message: 'call the dentist' }, opts);
    said('Quarter to six');

    const reply = await tool.execute({ when: '5 PM' }, opts);

    expect(reply).toMatch(asksWhenHolding('call the dentist'));
    expect(store.reminders).toHaveLength(0);
  });

  it('the held delivery method carries to the completing call, but never an address', async () => {
    const tool = setReminder();
    const { opts, said } = call(['user', 'Email me a reminder to call the dentist']);
    await tool.execute({ message: 'call the dentist', deliveryMethod: 'email' }, opts);
    said('At five');

    const reply = await tool.execute({ when: '5 PM' }, opts);

    // Email with no address: it asks for one, and that address goes through its own yes.
    expect(reply).toMatch(/I need a email address/);
    expect(store.reminders).toHaveLength(0);
  });

  it('nothing is held with the flag off, whatever the caller', () => {
    const { opts } = call(['user', 'Remind me to call the dentist']);

    const ask = holdForTime(opts.ctx, { message: 'call the dentist' }, ASK_WHEN, Date.now(), {
      REMINDER_TIME_FROM_CALLER: 'on',
    });

    expect(ask).toBeNull();
  });

  it('message may be left out of the call', () => {
    expect(setReminder().parameters.safeParse({ when: '5 PM' }).success).toBe(true);
  });

  it('a spoken form completes the held reminder end to end', async () => {
    const tool = setReminder();
    const { opts, said } = call(['user', 'Remind me to call the dentist']);
    await tool.execute({ message: 'call the dentist' }, opts);
    said('Half past five');

    const reply = await tool.execute({ when: '5:30 PM' }, opts);

    expect(reply).toMatch(/^Saved:/);
    expect((store.reminders[0].scheduledFor as Date).toISOString()).toBe(
      '2026-10-20T17:30:00.000Z'
    );
  });

  it('a bare clock time asks morning or evening; the answer saves it at the time they meant', async () => {
    const tool = setReminder();
    const { opts, said } = call(['user', 'Remind me to call the dentist at half past five']);

    const first = await tool.execute({ message: 'call the dentist', when: '5:30' }, opts);

    expect(first).toMatch(/^Not saved yet: they didn't say morning or evening, so I'm holding/);
    expect(first).toMatch(/Your next words to them: ask which/);
    expect(store.reminders).toHaveLength(0);

    said('In the evening');
    const reply = await tool.execute({ when: '5:30 PM' }, opts);

    expect(reply).toMatch(/^Saved: .*"call the dentist"/);
    expect(savedAt()).toBe('2026-10-20T17:30:00.000Z');
  });

  it('one turn with the half the caller gave saves that half', async () => {
    const { opts } = call([
      'user',
      'Remind me to call the dentist at half past five in the morning',
    ]);

    const reply = await setReminder().execute(
      { message: 'call the dentist', when: '5:30 AM' },
      opts
    );

    expect(reply).toMatch(/^Saved:/);
    expect(savedAt()).toBe('2026-10-21T05:30:00.000Z');
  });

  it('a time that passes the gate but reads as no time is held, not dropped', async () => {
    const tool = setReminder();
    const { opts, said } = call(['user', 'Remind me to call the dentist at half past five']);

    const first = await tool.execute({ message: 'call the dentist', when: 'half past five' }, opts);

    expect(first).toMatch(/^Not saved yet: "half past five" isn't a time I can read/);
    expect(store.reminders).toHaveLength(0);
    said('Evening');
    expect(await tool.execute({ when: '5:30 PM' }, opts)).toMatch(/^Saved: .*"call the dentist"/);
    expect(savedAt()).toBe('2026-10-20T17:30:00.000Z');
  });

  describe('a call with a crisis or care hold (toolWriteHeld)', () => {
    /** Ask, then answer the time, with the tool built with no session and `holdIt` on the live call. */
    async function askOnLiveCall(holdIt: (id: string) => void): Promise<unknown[]> {
      const tool = setReminder(undefined);
      const { opts, said } = call(['user', 'Remind me to call the dentist']);
      const release = noteLiveSession(opts.ctx.session, 'session-live-6336');
      holdIt('session-live-6336');
      const first = await tool.execute({ message: 'call the dentist' }, opts);
      said('At five');
      const second = await tool.execute({ when: '5 PM' }, opts);
      release();
      return [first, second];
    }

    it("crisis risk on the live call, tool built with no session: main's ask, nothing held or saved", async () => {
      expect(await askOnLiveCall((id) => store.riskCalls.add(id))).toEqual([
        ASK_WHEN,
        NOTHING_TO_SET,
      ]);
      expect(store.reminders).toHaveLength(0);
    });

    it("a care hold on the live call, tool built with no session: main's ask, nothing held or saved", async () => {
      expect(await askOnLiveCall((id) => store.heldCalls.add(id))).toEqual([
        ASK_WHEN,
        NOTHING_TO_SET,
      ]);
      expect(store.reminders).toHaveLength(0);
    });

    it("no time: main's ask, nothing held", async () => {
      store.heldCalls.add(SESSION);
      const tool = setReminder();
      const { opts, said } = call(['user', 'Remind me to call the dentist']);

      expect(await tool.execute({ message: 'call the dentist' }, opts)).toBe(ASK_WHEN);
      said('At five');
      expect(await tool.execute({ when: '5 PM' }, opts)).toBe(NOTHING_TO_SET);
      expect(store.reminders).toHaveLength(0);
    });

    it('a reminder held before the hold is not completed', async () => {
      const tool = setReminder();
      const { opts, said } = call(['user', 'Remind me to call the dentist']);
      await tool.execute({ message: 'call the dentist' }, opts);
      store.heldCalls.add(SESSION);
      said('At five');

      expect(await tool.execute({ when: '5 PM' }, opts)).toBe(NOTHING_TO_SET);
      expect(store.reminders).toHaveLength(0);
    });

    it.each([
      ['crisis risk on the call', () => store.riskCalls.add(SESSION)],
      ['a held user', () => store.heldUsers.add('test-user-3958')],
    ])("%s: main's ask, nothing held", async (_label, holdIt) => {
      holdIt();
      const tool = setReminder();
      const { opts, said } = call(['user', 'Remind me to call the dentist']);

      expect(await tool.execute({ message: 'call the dentist' }, opts)).toBe(ASK_WHEN);
      said('At five');
      expect(await tool.execute({ when: '5 PM' }, opts)).toBe(NOTHING_TO_SET);
      expect(store.reminders).toHaveLength(0);
    });

    it("spoken forms and the half-of-day ask are off: main's gate", async () => {
      store.heldCalls.add(SESSION);
      const { opts } = call(['user', 'Remind me to call the dentist at half past five']);

      const reply = await setReminder().execute(
        { message: 'call the dentist', when: '5:30 PM' },
        opts
      );

      expect(reply).toBe(ASK_WHEN);
      expect(store.reminders).toHaveLength(0);
    });
  });
});

describe('REMINDER_ASK_FOR_TIME off', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    process.env.REMINDER_TIME_FROM_CALLER = 'on';
    store.reminders.length = 0;
    store.heldCalls.clear();
    store.riskCalls.clear();
    store.heldUsers.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.REMINDER_TIME_FROM_CALLER;
  });

  it('no time: the old ask, nothing held', async () => {
    const { opts } = call(['user', 'Remind me to call the dentist']);

    const reply = await setReminder().execute({ message: 'call the dentist' }, opts);

    expect(reply).toBe(ASK_WHEN);
    expect(store.reminders).toHaveLength(0);
  });

  it('a later time alone is still refused for want of a task', () => {
    expect(setReminder().parameters.safeParse({ when: '5 PM' }).success).toBe(false);
  });

  it('spoken forms are matched as before', async () => {
    const { opts } = call(['user', 'Remind me to call the dentist at half past five']);

    const reply = await setReminder().execute(
      { message: 'call the dentist', when: '5:30 PM' },
      opts
    );

    expect(reply).toBe(ASK_WHEN);
    expect(store.reminders).toHaveLength(0);
  });
});

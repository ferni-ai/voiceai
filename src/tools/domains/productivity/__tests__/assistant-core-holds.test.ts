/**
 * The FERNI_ASSISTANT_CORE writers (addTask, completeTask, updateTask, recordCommitment) store
 * nothing on a call that keeps nothing personal: a care or crisis hold on the call, crisis risk
 * on the call, or a held caller (toolWriteHeld). The task tools are built with no session, as
 * the default tool path builds them, so the hold is read on the live call they run in. Reads are
 * unchanged, and an unheld call writes as on main. All ids and tasks are fictional.
 */
process.env.TZ = 'UTC';

import { beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('../../../../services/calendar/calendar-bridge.js', () => ({
  syncTaskToCalendar: vi.fn(async () => ({ success: true })),
  removeCalendarSyncedItem: vi.fn(async () => true),
}));
vi.mock('../../../../services/stores/productivity-store.js', () => ({
  getProductivityStore: () => ({
    loadUserData: vi.fn(async () => {}),
    getUserTasks: () => [],
    setTask: vi.fn(),
    deleteTask: vi.fn(),
  }),
}));
const saveCommitment = vi.fn(async (c: Record<string, unknown>) => ({
  commitment: { id: 'c1', ...c },
}));
vi.mock('../../../../services/superhuman/commitment-keeper.js', () => ({
  saveCommitment: (c: Record<string, unknown>) => saveCommitment(c),
  detectCommitment: vi.fn(),
  loadUserCommitments: vi.fn(),
  updateCommitmentStatus: vi.fn(),
  getFollowUpsForUser: vi.fn(),
}));

/**
 * The holds, as minor-care.ts reads them: a care hold on a call (writeHeld and careHeld), a
 * crisis hold on a call (writeHeld only), a held caller (both), a try-first visitor (writeHeld
 * only), and crisis risk on a call (crisisRiskThisCall).
 */
const held = vi.hoisted(() => ({
  care: new Set<string>(),
  crisis: new Set<string>(),
  users: new Set<string>(),
  tryFirst: new Set<string>(),
  risk: new Set<string>(),
}));
vi.mock('../../../../utils/minor-care.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/minor-care.js')>()),
  writeHeld: (userId: string | undefined, sessionId?: string) =>
    (!!sessionId && (held.care.has(sessionId) || held.crisis.has(sessionId))) ||
    (!!userId && (held.users.has(userId) || held.tryFirst.has(userId))),
  careHeld: (userId: string | undefined, sessionId?: string) =>
    (!!sessionId && held.care.has(sessionId)) || (!!userId && held.users.has(userId)),
}));
vi.mock('../../../../services/safety/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../services/safety/index.js')>()),
  crisisRiskThisCall: (sessionId: string) => held.risk.has(sessionId),
}));

import { MINOR_CARE_NOT_SAVED } from '../../../../utils/minor-care.js';
import { noteLiveSession } from '../../../registry/live-session.js';
import { NOT_KEPT_REPLY } from '../../../registry/not-kept.js';
import type { ToolContext } from '../../../registry/types.js';
import { commitmentTools } from '../commitments.js';
import { createTask, createTaskTools, getUserTasks } from '../tasks.js';

interface Exec {
  execute: (args: Record<string, unknown>, opts: unknown) => Promise<string> | string;
}
type TaskTools = Record<'addTask' | 'completeTask' | 'getTasks' | 'updateTask', Exec>;

/** The task tools as the registry builds them, updateTask included (TASK_EDITS on). */
function taskTools(): TaskTools {
  process.env.TASK_EDITS = 'on';
  try {
    return createTaskTools() as unknown as TaskTools;
  } finally {
    delete process.env.TASK_EDITS;
  }
}
const tools = taskTools();

const LIVE = 'session-live-holds';
let n = 0;
let user = '';
let release: () => void = () => {};
/** The run context of a call live under LIVE, for `user`. */
let opts: { ctx: { userData: { userId: string }; session: object } };

beforeEach(() => {
  for (const set of Object.values(held)) set.clear();
  saveCommitment.mockClear();
  release();
  user = `holds-user-${++n}`;
  const session = {};
  release = noteLiveSession(session, LIVE);
  opts = { ctx: { userData: { userId: user }, session } };
});

/** recordCommitment, built for `user`, saying a plan on the live call. */
async function recordSister(): Promise<unknown> {
  const record = commitmentTools
    .find((t) => t.id === 'recordCommitment')
    ?.create({ userId: user } as ToolContext) as unknown as Exec;
  return record.execute(
    { statement: 'I am going to call my sister on Sunday', summary: 'call my sister' },
    opts
  );
}

const titles = (): string[] => getUserTasks(user).map((t) => `${t.title}:${t.status}`);
const NOT_KEPT = /^Not saved: nothing personal is kept from this call/;

const HOLDS: Array<[string, () => void]> = [
  ['crisis risk on the live call', () => held.risk.add(LIVE)],
  ['a care hold on the live call', () => held.care.add(LIVE)],
  ['a crisis hold on the live call', () => held.crisis.add(LIVE)],
  ['a held caller', () => held.users.add(user)],
  ['a try-first visitor', () => held.tryFirst.add(user)],
];

describe.each(HOLDS)('%s', (_label, holdIt) => {
  it('addTask stores nothing and says it was not saved', async () => {
    holdIt();
    const reply = await tools.addTask.execute({ title: 'Return the library books' }, opts);
    expect(reply).toMatch(NOT_KEPT);
    expect(titles()).toEqual([]);
  });

  it('completeTask leaves the task open', async () => {
    await createTask({ userId: user, title: 'Water the ferns' });
    holdIt();
    const reply = await tools.completeTask.execute({ taskTitle: 'ferns' }, opts);
    expect(reply).toMatch(NOT_KEPT);
    expect(titles()).toEqual(['Water the ferns:pending']);
  });

  it('updateTask changes nothing', async () => {
    await createTask({ userId: user, title: 'Water the ferns' });
    holdIt();
    const reply = await tools.updateTask.execute(
      { taskTitle: 'ferns', newTitle: 'Water the orchids' },
      opts
    );
    expect(reply).toMatch(NOT_KEPT);
    expect(titles()).toEqual(['Water the ferns:pending']);
  });

  it('recordCommitment stores nothing', async () => {
    holdIt();
    const reply = await recordSister();
    expect(String(reply)).toMatch(/^Not saved: nothing/);
    expect(saveCommitment).not.toHaveBeenCalled();
  });

  it('getTasks still reads the list', async () => {
    await createTask({ userId: user, title: 'Water the ferns' });
    holdIt();
    expect(await tools.getTasks.execute({ filter: 'all' }, opts)).toContain('Water the ferns');
  });
});

describe('recordCommitment on a held call: which not-saved reply', () => {
  it('crisis risk on the live call: the neutral reply, never the cheer-them-on text', async () => {
    held.risk.add(LIVE);
    const reply = await recordSister();
    expect(reply).toBe(NOT_KEPT_REPLY);
    expect(String(reply)).not.toMatch(/cheer/i);
    expect(saveCommitment).not.toHaveBeenCalled();
  });

  it('a crisis hold with no crisis risk noted: the neutral reply', async () => {
    held.crisis.add(LIVE);
    const reply = await recordSister();
    expect(reply).toBe(NOT_KEPT_REPLY);
    expect(saveCommitment).not.toHaveBeenCalled();
  });

  it('a try-first visitor: the neutral reply', async () => {
    held.tryFirst.add(user);
    expect(await recordSister()).toBe(NOT_KEPT_REPLY);
    expect(saveCommitment).not.toHaveBeenCalled();
  });

  it.each([
    ['a care hold on the live call', () => held.care.add(LIVE)],
    ['a held caller', () => held.users.add(user)],
  ])('%s: the minor-care reply, as on main', async (_label, holdIt) => {
    holdIt();
    expect(await recordSister()).toBe(MINOR_CARE_NOT_SAVED);
    expect(saveCommitment).not.toHaveBeenCalled();
  });
});

describe('no hold: the writers act as on main', () => {
  it('addTask, updateTask and completeTask each change the list', async () => {
    expect(await tools.addTask.execute({ title: 'Water the ferns' }, opts)).toMatch(/^Added/);
    await tools.updateTask.execute({ taskTitle: 'ferns', newTitle: 'Water the orchids' }, opts);
    expect(titles()).toEqual(['Water the orchids:pending']);
    expect(await tools.completeTask.execute({ taskTitle: 'orchids' }, opts)).toMatch(/^Done!/);
    expect(titles()).toEqual(['Water the orchids:completed']);
  });

  it('recordCommitment stores the commitment', async () => {
    await recordSister();
    expect(saveCommitment).toHaveBeenCalledTimes(1);
  });

  it('a hold on another call holds nothing here', async () => {
    held.care.add('session-someone-else');
    held.crisis.add('session-someone-else');
    held.risk.add('session-someone-else');
    expect(await tools.addTask.execute({ title: 'Water the ferns' }, opts)).toMatch(/^Added/);
    expect(titles()).toEqual(['Water the ferns:pending']);
  });
});

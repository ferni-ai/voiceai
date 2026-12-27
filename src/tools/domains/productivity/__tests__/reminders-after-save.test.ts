/**
 * setReminder's bookkeeping after a good save (afterReminderSaved in reminders.ts): the promise
 * record, cancelling the earlier reminder a corrected time replaces, and the call's memory of the
 * new one. Each row drives the real tool; only the stores and the call-memory helpers are faked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Earlier {
  id: string;
  message: string;
  scheduledFor: Date;
}

const run = vi.hoisted(() => ({
  earlier: undefined as Earlier | undefined,
  cancel: true as boolean | 'throw',
  cancelled: [] as string[],
  remembered: [] as unknown[],
  order: [] as string[],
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
  createReminder: vi.fn(async (params: Record<string, unknown>) => ({ id: 'rem-1', ...params })),
  cancelReminder: vi.fn(async (id: string) => {
    run.order.push('cancel');
    run.cancelled.push(id);
    if (run.cancel === 'throw') throw new Error('store unavailable');
    return run.cancel;
  }),
}));
vi.mock('../../../../services/superhuman/semantic-intelligence/promise-keeper.js', () => ({
  recordReminderPromise: vi.fn(async () => {
    run.order.push('promise');
  }),
}));
vi.mock('../reminder-time-heard.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../reminder-time-heard.js')>()),
  earlierReminderFor: vi.fn(() => {
    run.order.push('earlier');
    return run.earlier;
  }),
  rememberReminderSet: vi.fn((_runCtx: unknown, reminder: unknown) => {
    run.order.push('remember');
    run.remembered.push(reminder);
  }),
}));
vi.mock('../../../../services/outreach/user-reach.js', () => ({ userReach: vi.fn() }));
vi.mock('../../../../config/assistant-actions-flag.js', () => ({
  isAssistantActionsReal: () => false,
}));

import type { ToolContext } from '../../../registry/types.js';
import { reminderTools } from '../reminders.js';

const ctx: ToolContext = { userId: 'member-test', agentId: 'ferni', agentDisplayName: 'Ferni' };
async function setReminder(): Promise<string> {
  const def = reminderTools.find((d) => d.id === 'setReminder');
  if (!def) throw new Error('setReminder is not registered');
  const tool = def.create(ctx) as unknown as {
    execute: (args: Record<string, unknown>) => Promise<unknown>;
  };
  return String(await tool.execute({ message: 'water the plants', when: 'in 2 hours' }));
}
const EARLIER: Earlier = {
  id: 'rem-0',
  message: 'water the plants',
  scheduledFor: new Date('2030-01-01T15:00:00Z'),
};

describe('setReminder: after a good save', () => {
  beforeEach(() => {
    run.earlier = undefined;
    run.cancel = true;
    run.cancelled = [];
    run.remembered = [];
    run.order = [];
  });

  it('says it replaces the earlier reminder when that one really was cancelled', async () => {
    run.earlier = EARLIER;

    const said = await setReminder();

    expect(run.cancelled).toEqual(['rem-0']);
    expect(said).toContain('It replaces the one for');
  });

  it('says nothing about replacing when cancelling the earlier one returned false', async () => {
    run.earlier = EARLIER;
    run.cancel = false;

    const said = await setReminder();

    expect(run.cancelled).toEqual(['rem-0']);
    expect(said).toContain('Saved:');
    expect(said).not.toContain('It replaces');
  });

  it('says nothing about replacing when cancelling the earlier one threw', async () => {
    run.earlier = EARLIER;
    run.cancel = 'throw';

    const said = await setReminder();

    expect(said).toContain('Saved:');
    expect(said).not.toContain('It replaces');
  });

  it('never cancels the reminder it just saved when the lookup hands back the same id', async () => {
    run.earlier = { ...EARLIER, id: 'rem-1' };

    const said = await setReminder();

    expect(run.cancelled).toEqual([]);
    expect(said).not.toContain('It replaces');
  });

  it('remembers the new reminder for this call, with what was asked', async () => {
    await setReminder();

    expect(run.remembered).toEqual([
      { id: 'rem-1', message: 'water the plants', scheduledFor: expect.any(Date) },
    ]);
  });

  // The earlier lookup must run before this reminder is remembered: otherwise it finds the new
  // one (stopped only by the same-id guard) and the reminder it should replace is never cancelled.
  it('runs promise, earlier lookup, cancel, then remember, in that order', async () => {
    run.earlier = EARLIER;

    await setReminder();

    expect(run.order).toEqual(['promise', 'earlier', 'cancel', 'remember']);
  });
});

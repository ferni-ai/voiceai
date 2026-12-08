/**
 * setReminder's failed save is a structured failure ({ success: false }), never words that could
 * pass for done. On main it answered "I couldn't set that reminder. Let me try again in a
 * moment.": plain text that the success: false readers (TOOL_RESULT_ERRORS, the tool status
 * reader) took for a success, and a retry nothing runs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ fail: false, promises: 0, afterFails: '' }));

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
    if (saved.fail) throw new Error('store unavailable');
    return { id: 'rem-1', ...params };
  }),
}));
vi.mock('../../../../services/superhuman/semantic-intelligence/promise-keeper.js', () => ({
  recordReminderPromise: vi.fn(async () => {
    if (saved.afterFails === 'promise') throw new Error('promise store unavailable');
    saved.promises += 1;
  }),
}));
vi.mock('../reminder-time-heard.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../reminder-time-heard.js')>()),
  rememberReminderSet: vi.fn(() => {
    if (saved.afterFails === 'remember') throw new Error('call memory unavailable');
  }),
}));
vi.mock('../../../../services/outreach/user-reach.js', () => ({ userReach: vi.fn() }));
vi.mock('../../../../config/assistant-actions-flag.js', () => ({
  isAssistantActionsReal: () => false,
}));

import type { ToolContext } from '../../../registry/types.js';
import { reminderTools } from '../reminders.js';

interface Exec {
  execute: (args: Record<string, unknown>, opts?: unknown) => Promise<unknown>;
}

const ctx: ToolContext = { userId: 'member-test', agentId: 'ferni', agentDisplayName: 'Ferni' };
function setReminder(): Exec {
  const def = reminderTools.find((d) => d.id === 'setReminder');
  if (!def) throw new Error('setReminder is not registered');
  return def.create(ctx) as unknown as Exec;
}

describe('setReminder: a save that fails', () => {
  beforeEach(() => {
    saved.fail = false;
    saved.promises = 0;
    saved.afterFails = '';
  });

  it('a save that works still reads back what was stored', async () => {
    const said = await setReminder().execute({ message: 'water the plants', when: 'in 2 hours' });

    expect(said).toEqual(expect.stringContaining('Saved:'));
    expect(saved.promises).toBe(1);
  });

  it('a failed save returns success: false with no retry promised, and records no promise', async () => {
    saved.fail = true;

    const said = await setReminder().execute({ message: 'water the plants', when: 'in 2 hours' });

    expect(said).toEqual({
      success: false,
      error: "I couldn't save that reminder, so nothing is set.",
      code: 'NOT_SAVED',
    });
    expect(JSON.stringify(said)).not.toMatch(/try again in a moment|Saved:/i);
    expect(saved.promises).toBe(0);
  });

  // The reminder is stored and will fire: a later bookkeeping step failing must not say "nothing is set".
  it.each(['promise', 'remember'])(
    'a save that works stays "Saved:" when the %s step after it throws',
    async (step) => {
      saved.afterFails = step;

      const said = await setReminder().execute({ message: 'water the plants', when: 'in 2 hours' });

      expect(said).toEqual(expect.stringContaining('Saved:'));
      expect(JSON.stringify(said)).not.toMatch(/nothing is set|NOT_SAVED/);
    }
  );
});

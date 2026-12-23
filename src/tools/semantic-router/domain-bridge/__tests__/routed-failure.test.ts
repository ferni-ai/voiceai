/**
 * ROUTER_STRUCTURED_FAILURE (#4812): the semantic router speaks a tool's result without the model.
 * A structured failure ({ success: false, error }) went through String(result) with success: true,
 * so a failed reminder save was spoken as "[object Object]" and counted as done.
 *
 * Rows run the real domain-bridge executeDomainTool with its real TOOL_MAPPINGS (reminder_manage ->
 * setReminder) and the real setReminder, whose save is forced to fail the way #4766's test does.
 * Only getTool is replaced, to hand the router that definition (or an exempt one).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ fail: false }));
const routed = vi.hoisted(() => ({ tool: undefined as unknown }));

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
  recordReminderPromise: vi.fn(async () => undefined),
}));
vi.mock('../../../domains/productivity/reminder-time-heard.js', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../../../domains/productivity/reminder-time-heard.js')
  >()),
  rememberReminderSet: vi.fn(),
}));
vi.mock('../../../../services/outreach/user-reach.js', () => ({ userReach: vi.fn() }));
vi.mock('../../../../config/assistant-actions-flag.js', () => ({
  isAssistantActionsReal: () => false,
}));
vi.mock('../../../registry/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../registry/index.js')>()),
  getTool: () => routed.tool,
}));

import type { ToolDefinition } from '../../../registry/types.js';
import { reminderTools } from '../../../domains/productivity/reminders.js';
import { executeDomainTool } from '../index.js';

const SET_REMINDER = reminderTools.find((d) => d.id === 'setReminder');
const NOT_SAVED = "I couldn't save that reminder, so nothing is set.";
const NOT_SAVED_RESULT = { success: false, error: NOT_SAVED, code: 'NOT_SAVED' };

/** A definition whose tool returns `result`, in `domain` (and with `id`). */
const returning = (result: unknown, domain = 'productivity', id = 'plainTool'): ToolDefinition =>
  ({
    id,
    domain,
    create: () => ({ execute: async () => result }),
  }) as unknown as ToolDefinition;

const context = {
  userId: 'member-test',
  sessionId: 'session-test',
  personaId: 'ferni',
  conversationHistory: [],
  services: undefined,
};
const remind = () =>
  executeDomainTool(
    'reminder_manage',
    { message: 'water the plants', when: 'in 2 hours' },
    context
  );

beforeEach(() => {
  saved.fail = false;
  routed.tool = SET_REMINDER;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the router reads a routed tool failure (ROUTER_STRUCTURED_FAILURE)', () => {
  it('is wired to the real setReminder', () => {
    expect(SET_REMINDER?.id).toBe('setReminder');
  });

  it('flag on: a failed save is a failure in the tool own words, never "[object Object]"', async () => {
    vi.stubEnv('ROUTER_STRUCTURED_FAILURE', 'on');
    saved.fail = true;

    const result = await remind();

    expect(result).toEqual({
      success: false,
      error: NOT_SAVED,
      naturalResponse: NOT_SAVED,
      speakImmediately: true,
      data: { result: NOT_SAVED_RESULT },
    });
    expect(JSON.stringify(result)).not.toContain('[object Object]');
  });

  it.each([
    ['off', 'off'],
    ['unset', undefined],
  ])('flag %s: a failed save is exactly as on main', async (_label, value) => {
    if (value !== undefined) vi.stubEnv('ROUTER_STRUCTURED_FAILURE', value);
    saved.fail = true;

    expect(await remind()).toEqual({
      success: true,
      naturalResponse: '[object Object]',
      speakImmediately: true,
      data: { result: NOT_SAVED_RESULT },
    });
  });

  it('flag on: a save that works is spoken as before', async () => {
    vi.stubEnv('ROUTER_STRUCTURED_FAILURE', 'on');

    const result = await remind();

    expect(result.success).toBe(true);
    expect(result.naturalResponse).toEqual(expect.stringContaining('Saved:'));
  });

  it('flag on: a failure with no words says the stock line; message words are used', async () => {
    vi.stubEnv('ROUTER_STRUCTURED_FAILURE', 'on');

    routed.tool = returning({ success: false });
    expect(await remind()).toMatchObject({
      success: false,
      naturalResponse: "That didn't go through.",
    });
    routed.tool = returning({ success: false, message: 'The list is full.' });
    expect(await remind()).toMatchObject({ success: false, naturalResponse: 'The list is full.' });
  });

  it.each([
    ['a non-failure object', { success: true, message: 'ok' }],
    ['an object with no success field', { items: 2 }],
  ])('flag on: %s is exactly as on main', async (_label, value) => {
    vi.stubEnv('ROUTER_STRUCTURED_FAILURE', 'on');
    routed.tool = returning(value);

    expect(await remind()).toEqual({
      success: true,
      naturalResponse: '[object Object]',
      speakImmediately: true,
      data: { result: value },
    });
  });

  it.each(['ON', 'true', '1', 'live'])(
    'flag set to %s: a failed save is a failure, as with "on"',
    async (value) => {
      vi.stubEnv('ROUTER_STRUCTURED_FAILURE', value);
      saved.fail = true;

      expect(await remind()).toMatchObject({ success: false, naturalResponse: NOT_SAVED });
    }
  );

  it.each([
    ['a presence-domain tool', returning(NOT_SAVED_RESULT, 'presence')],
    ['a human-transfer-domain tool', returning(NOT_SAVED_RESULT, 'human-transfer')],
    ['sendSupportCall', returning(NOT_SAVED_RESULT, 'outreach', 'sendSupportCall')],
    ['a crisis-domain tool', returning(NOT_SAVED_RESULT, 'crisis')],
    ['a trauma-support-domain tool', returning(NOT_SAVED_RESULT, 'trauma-support')],
    [
      'a tool with crisis as an additional domain',
      Object.assign(returning(NOT_SAVED_RESULT), { additionalDomains: ['crisis'] }),
    ],
  ])('flag on: %s, whose results are never changed, is exactly as on main', async (_l, tool) => {
    vi.stubEnv('ROUTER_STRUCTURED_FAILURE', 'on');
    routed.tool = tool;

    expect(await remind()).toEqual({
      success: true,
      naturalResponse: '[object Object]',
      speakImmediately: true,
      data: { result: NOT_SAVED_RESULT },
    });
  });
});

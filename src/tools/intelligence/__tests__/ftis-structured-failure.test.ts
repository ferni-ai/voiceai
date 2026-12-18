/**
 * FTIS direct execution (on when FTIS routes a turn) honours a tool's structured failure.
 * On main, an object result was read only for message/response/result/naturalResponse, so
 * setReminder's failed save ({ success: false, error, code }) came back success: true,
 * bypassLLM: true and was spoken to the caller as "Done!". These rows drive the real path:
 * a reminder query through extractArguments, the domain bridge and the real setReminder tool.
 * The FTIS error is not passed on to the model (see ftis-outcome.ts); these rows pin only that a
 * failure is never spoken past it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ fail: false }));

vi.mock('../../../utils/safe-logger.js', () => {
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
vi.mock('../../../services/scheduling/reminder-scheduler.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/scheduling/reminder-scheduler.js')>()),
  createReminder: vi.fn(async (params: Record<string, unknown>) => {
    if (saved.fail) throw new Error('store unavailable');
    return { id: 'rem-1', ...params };
  }),
}));
vi.mock('../../../services/superhuman/semantic-intelligence/promise-keeper.js', () => ({
  recordReminderPromise: vi.fn(async () => undefined),
}));
vi.mock('../../../services/outreach/user-reach.js', () => ({ userReach: vi.fn() }));
vi.mock('../../../config/assistant-actions-flag.js', () => ({
  isAssistantActionsReal: () => false,
}));
// The registry, narrowed to the real reminder tools (the full registry loads every domain).
vi.mock('../../registry/index.js', async () => {
  const { reminderTools } = await import('../../domains/productivity/reminders.js');
  return { toolRegistry: { get: (id: string) => reminderTools.find((d) => d.id === id) } };
});

import { ftisOutcome } from '../ftis-outcome.js';
import { executeDirectFromClassification } from '../tool-executor.js';

const classification = {
  fineCategory: 'reminder_manage',
  toolIds: ['setReminder'],
  combinedConfidence: 0.95,
};
const ask = (query: string) =>
  executeDirectFromClassification(classification, query, {
    userId: 'member-test',
    sessionId: 'session-test',
  });
const QUERY = 'remind me to water the plants tomorrow at 9am';

describe('FTIS direct execution: a reminder that fails to save', () => {
  beforeEach(() => {
    saved.fail = false;
  });

  // Both runFTISRouting callers speak only when bypassLLM is true, so this turn goes to the model.
  it('a failed save is a failure that never bypasses the model, never "Done!"', async () => {
    saved.fail = true;

    const result = await ask(QUERY);

    expect(result.toolId).toBe('setReminder');
    expect(result.success).toBe(false);
    expect(result.bypassLLM).toBe(false);
    expect(result.naturalResponse).not.toMatch(/done/i);
    expect(result.error).toBe("I couldn't save that reminder, so nothing is set.");
  });

  it('a save that works is unchanged: spoken directly, reading back what was stored', async () => {
    const result = await ask(QUERY);

    expect(result.success).toBe(true);
    expect(result.bypassLLM).toBe(true);
    expect(result.naturalResponse).toMatch(/^Saved: .*water the plants/);
  });
});

describe('ftisOutcome: what a tool result means', () => {
  it.each([
    [{ success: false }, "That didn't go through."],
    [{ success: false, error: '', message: 'No such list.' }, 'No such list.'],
    [{ success: false, error: 'Nothing was sent.', message: 'Sent!' }, 'Nothing was sent.'],
  ])('a structured failure %j goes to the model with its own words', (result, words) => {
    expect(ftisOutcome(result)).toEqual({
      success: false,
      naturalResponse: words,
      error: words,
      bypassLLM: false,
    });
  });

  it.each([
    ['Timer set for 5 minutes.', 'Timer set for 5 minutes.'],
    [{ message: 'Lights on.' }, 'Lights on.'],
    [{ success: true, data: { id: 'x' } }, 'Done!'],
    [undefined, 'Done!'],
  ])('anything else is unchanged: %j is spoken as %j', (result, words) => {
    expect(ftisOutcome(result)).toEqual({ success: true, naturalResponse: words, bypassLLM: true });
  });
});

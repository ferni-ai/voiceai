/**
 * backgroundFollowUp and backgroundCall log the user id and channel, never the name of the person
 * being reached or the call's objective, which names them too (#4978).
 *
 * Both tools run for real with a fictional name, queueing into stand-in executors. The caller's
 * spoken yes is not under test, so OUTBOUND_CONFIRM is off. Mocked: the logger (it records), the two
 * executors, and the agents SDK's tool wrapper (as the domains' own tests do).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LoggedLine } from '../../tests/helpers/log-recorder.js';
import { fieldsOf, linesNaming } from '../../tests/helpers/log-recorder.js';

const h = vi.hoisted(() => ({ lines: [] as LoggedLine[] }));

vi.mock('../../utils/safe-logger.js', async (importOriginal) => {
  const { recordingLogger } = await import('../../tests/helpers/log-recorder.js');
  const logger = recordingLogger(h.lines);
  return {
    ...(await importOriginal<object>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});
// The real package under the stub: telephony scripts reach the personas index, which loads audio.
vi.mock('@livekit/agents', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@livekit/agents')>()),
  llm: { tool: (config: { execute: unknown }) => ({ execute: config.execute }) },
}));
vi.mock('../../services/background-agents/executors/followup-executor.js', () => ({
  followupBlocker: async () => null,
  queueFollowup: async () => 'task-followup-0001',
}));
vi.mock('../../services/background-agents/executors/call-executor.js', () => ({
  cantCallReply: async () => null,
  gatedCallReply: async () => null,
  queueCall: async () => 'task-call-0001',
}));

const communication = await import('../domains/communication/index.js');
const proactive = await import('../domains/proactive/index.js');

const NAME = 'Marisol Quenby';
const ctx = { userId: 'owner-1', agentId: 'ferni', agentDisplayName: 'Ferni', sessionId: 's-1' };
type Execute = (args: Record<string, unknown>) => Promise<unknown>;
function tool(defs: Array<{ id: string; create: (c: typeof ctx) => unknown }>, id: string) {
  const def = defs.find((d) => d.id === id);
  if (!def) throw new Error(`no ${id} tool`);
  return (def.create(ctx) as { execute: Execute }).execute;
}

beforeEach(() => {
  h.lines.length = 0;
  vi.stubEnv('OUTBOUND_CONFIRM', 'off');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('background follow-ups and calls: no name in their logs (#4978)', () => {
  it('backgroundFollowUp logs the user id and channel, never the recipient', async () => {
    const out = await tool(
      communication.definitions,
      'backgroundFollowUp'
    )({
      recipientName: NAME,
      subject: 'Sunday',
      message: 'Thanks for the help with the move.',
      channel: 'email',
    });

    expect(String(out)).toContain('Follow-Up Scheduled');
    expect(fieldsOf(h.lines, 'Queueing background follow-up')).toEqual({
      userId: 'owner-1',
      channel: 'email',
    });
    expect(linesNaming(h.lines, NAME.split(' '))).toEqual([]);
  });

  it('backgroundCall logs the user id, never the contact or the objective', async () => {
    const out = await tool(
      proactive.definitions,
      'backgroundCall'
    )({
      contactName: NAME,
      objective: `ask ${NAME} if Sunday still works`,
    });

    expect(String(out)).toContain('Call Scheduled');
    expect(fieldsOf(h.lines, 'Queueing background call')).toEqual({ userId: 'owner-1' });
    expect(linesNaming(h.lines, NAME.split(' '))).toEqual([]);
  });
});

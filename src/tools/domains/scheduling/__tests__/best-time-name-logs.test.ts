/**
 * getOptimalSendTime and scheduleAtBestTime log the user id and channel, never the name of the
 * person the caller wants to reach (#4978).
 *
 * Both tools run for real with a fictional name. The learned-timing read is a stand-in that throws
 * (no data yet), so each tool logs its start and its failure. Mocked: the logger (it records), the
 * timing read, and the profile, sending and reminder modules the domain loads.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LoggedLine } from '../../../../tests/helpers/log-recorder.js';
import { fieldsOf, linesNaming } from '../../../../tests/helpers/log-recorder.js';

const h = vi.hoisted(() => ({ lines: [] as LoggedLine[] }));

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const { recordingLogger } = await import('../../../../tests/helpers/log-recorder.js');
  const logger = recordingLogger(h.lines);
  return {
    ...(await importOriginal<object>()),
    createLogger: () => logger,
    getLogger: () => logger,
  };
});
vi.mock('../../../../services/contacts/optimal-timing.js', () => ({
  getTimingRecommendation: async () => {
    throw new Error('no response history yet');
  },
}));
vi.mock('../../../../memory/profile-store.js', () => ({
  getProfileStore: async () => ({ getProfile: async () => ({}), saveProfile: async () => {} }),
}));
vi.mock('../../../../services/communication-service.js', () => ({
  sendSMS: vi.fn(async () => 'sent'),
  sendEmail: vi.fn(async () => 'sent'),
}));
vi.mock('../../../../services/scheduling/reminder-scheduler.js', async (orig) => ({
  ...(await orig<object>()),
  createReminder: vi.fn(async () => ({ id: 'r1' })),
  startReminderScheduler: () => undefined,
}));
vi.mock('../../../../services/superhuman/semantic-intelligence/promise-keeper.js', () => ({
  recordScheduledPromise: async () => undefined,
  recordReminderPromise: async () => undefined,
}));

const { definitions } = await import('../index.js');

const NAME = 'Marisol Quenby';
const ctx = { userId: 'owner-1', agentId: 'ferni', agentDisplayName: 'Ferni' };
async function run(id: string, args: Record<string, unknown>): Promise<string> {
  const def = definitions.find((d) => d.id === id);
  if (!def) throw new Error(`no ${id} tool`);
  const call = { ctx: { userData: { userId: ctx.userId, verifiedCaller: true } } };
  return String(await def.create(ctx).execute(args, call));
}

beforeEach(() => {
  h.lines.length = 0;
});

describe('best-time scheduling: no contact name in its logs (#4978)', () => {
  it('getOptimalSendTime logs the user id, never the name', async () => {
    const out = await run('getOptimalSendTime', { contactName: NAME });

    expect(out).toContain(NAME); // the reply to the caller still names them
    expect(fieldsOf(h.lines, '🧠 Getting optimal send time')).toEqual({ userId: 'owner-1' });
    expect(fieldsOf(h.lines, 'Failed to get optimal timing')).toBeDefined();
    expect(linesNaming(h.lines, NAME.split(' '))).toEqual([]);
  });

  it('scheduleAtBestTime logs the user id and channel, never the name', async () => {
    await run('scheduleAtBestTime', {
      message: 'ask about the move',
      contactName: NAME,
      channel: 'text',
    });

    expect(fieldsOf(h.lines, '🧠 Scheduling at optimal time')).toEqual({
      userId: 'owner-1',
      channel: 'text',
    });
    expect(fieldsOf(h.lines, 'Failed to schedule at optimal time')).toBeDefined();
    expect(linesNaming(h.lines, NAME.split(' '))).toEqual([]);
  });
});

/**
 * A repeating reminder's next occurrence goes through UnifiedActionGate as a
 * confirmed owner reminder write; with the gate off it is a plain createReminder.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const createReminder = vi.hoisted(() => vi.fn());
vi.mock('../../scheduling/reminder-scheduler.js', () => ({ createReminder }));
vi.mock('../live-safety.js', () => import('./no-live-holds.js')); // no live holds

import { gatedRepeatReminderCreate } from '../index.js';

/** The mocked live-safety module's record of each gate resolve. */
interface GateHolds {
  askedSessions: unknown[];
}

// the live-safety module here is the no-live-holds stub the vi.mock above swaps in
const gateHolds = async (): Promise<GateHolds> =>
  (await import('../live-safety.js')) as unknown as GateHolds;

const input = {
  userId: 'u-fict-1',
  message: 'Water the plants',
  scheduledFor: new Date('2027-01-04T17:00:00Z'),
  timezone: 'America/Denver',
  deliveryMethod: 'in_app' as const,
  deliveryAddress: '',
};

describe('gatedRepeatReminderCreate', () => {
  beforeEach(async () => {
    createReminder.mockReset();
    createReminder.mockResolvedValue({ id: 'rem-2' });
    (await gateHolds()).askedSessions.length = 0;
  });

  it('creates the reminder when the gate is off', async () => {
    expect(await gatedRepeatReminderCreate(input, { UNIFIED_ACTION_GATE: 'off' })).toBe('rem-2');
    expect(createReminder).toHaveBeenCalledWith(input);
    expect((await gateHolds()).askedSessions).toHaveLength(0);
  });

  it('creates it through the gate, once, when the gate is on', async () => {
    expect(await gatedRepeatReminderCreate(input, { UNIFIED_ACTION_GATE: 'on' })).toBe('rem-2');
    expect(createReminder).toHaveBeenCalledTimes(1);
    // the gate read the safety state once: the write went through it, not around it
    expect((await gateHolds()).askedSessions).toHaveLength(1);
  });
});

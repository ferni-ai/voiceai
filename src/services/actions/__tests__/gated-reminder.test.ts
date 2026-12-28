/**
 * A repeating reminder's next occurrence goes through UnifiedActionGate as a
 * confirmed owner reminder write; with the gate off it is a plain createReminder.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const createReminder = vi.hoisted(() => vi.fn());
vi.mock('../../scheduling/reminder-scheduler.js', () => ({ createReminder }));

import { gatedRepeatReminderCreate } from '../index.js';

const input = {
  userId: 'u-fict-1',
  message: 'Water the plants',
  scheduledFor: new Date('2027-01-04T17:00:00Z'),
  timezone: 'America/Denver',
  deliveryMethod: 'in_app' as const,
  deliveryAddress: '',
};

describe('gatedRepeatReminderCreate', () => {
  beforeEach(() => {
    createReminder.mockReset();
    createReminder.mockResolvedValue({ id: 'rem-2' });
  });

  it('creates the reminder when the gate is off', async () => {
    expect(await gatedRepeatReminderCreate(input, { UNIFIED_ACTION_GATE: 'off' })).toBe('rem-2');
    expect(createReminder).toHaveBeenCalledWith(input);
  });

  it('creates it through the gate, once, when the gate is on', async () => {
    expect(await gatedRepeatReminderCreate(input, { UNIFIED_ACTION_GATE: 'on' })).toBe('rem-2');
    expect(createReminder).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { gatedReminderCancel, gatedReminderCreate } from '../action-gate.js';

const mockCreateReminder = vi.fn(async (params: { userId: string; message: string }) => ({
  id: 'rem_test_1',
  userId: params.userId,
  message: params.message,
  scheduledFor: new Date('2026-12-22T15:00:00.000Z'),
  timezone: 'America/New_York',
  deliveryMethod: 'in_app' as const,
  deliveryAddress: '',
  status: 'pending' as const,
  createdAt: new Date('2026-12-21T15:00:00.000Z'),
  attempts: 0,
}));

const mockCancelReminder = vi.fn(async (_id: string) => true);

vi.mock('../../scheduling/reminder-scheduler.js', () => ({
  createReminder: mockCreateReminder,
  cancelReminder: mockCancelReminder,
}));

describe('action-gate reminder wrappers', () => {
  it('delegates cleanly when UNIFIED_ACTION_GATE is off by default', async () => {
    mockCreateReminder.mockClear();
    mockCancelReminder.mockClear();

    const created = await gatedReminderCreate(
      {
        userId: 'user-1',
        message: 'Call mom',
        scheduledFor: new Date('2026-12-22T15:00:00.000Z'),
        deliveryMethod: 'in_app',
        deliveryAddress: '',
      },
      { env: {} }
    );
    expect(created.id).toBe('rem_test_1');
    expect(mockCreateReminder).toHaveBeenCalledTimes(1);

    const cancelled = await gatedReminderCancel('rem_test_1', 'user-1', { env: {} });
    expect(cancelled).toBe(true);
    expect(mockCancelReminder).toHaveBeenCalledWith('rem_test_1');
  });

  it('blocks reminder creation under active crisis or minor hold when UNIFIED_ACTION_GATE=on', async () => {
    mockCreateReminder.mockClear();

    await expect(
      gatedReminderCreate(
        {
          userId: 'user-crisis',
          message: 'Follow up',
          scheduledFor: new Date('2026-12-22T15:00:00.000Z'),
          deliveryMethod: 'sms',
          deliveryAddress: '+15551234567',
        },
        {
          env: { UNIFIED_ACTION_GATE: 'on' },
          safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
        }
      )
    ).rejects.toThrow(/BLOCKED_ACTIVE_CRISIS/);
    expect(mockCreateReminder).not.toHaveBeenCalled();

    const blockedCancel = await gatedReminderCancel('rem_test_1', 'user-minor', {
      env: { UNIFIED_ACTION_GATE: 'on' },
      safety: { speakerVerified: true, actorKind: 'owner', minorHeld: true },
    });
    expect(blockedCancel).toBe(false);
  });
});

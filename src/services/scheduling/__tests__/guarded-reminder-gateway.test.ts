import { beforeEach, describe, expect, it, vi } from 'vitest';

const reminderMocks = vi.hoisted(() => ({
  createReminder: vi.fn(async () => ({
    id: 'rem-1',
    userId: 'user-1',
    message: 'Take a walk',
    scheduledFor: new Date('2026-12-13T16:00:00Z'),
    timezone: 'America/New_York',
    deliveryMethod: 'sms' as const,
    deliveryAddress: '+15550100100',
    status: 'pending' as const,
    createdAt: new Date('2026-12-13T15:00:00Z'),
    retryCount: 0,
  })),
  cancelReminder: vi.fn(async () => true),
}));

vi.mock('../reminder-scheduler.js', () => reminderMocks);

import { UnifiedActionGate } from '../../actions/action-gate.js';
import { cancelGuardedReminder, dispatchGuardedReminder } from '../guarded-reminder-gateway.js';

const sampleParams = {
  userId: 'user-1',
  message: 'Take a walk',
  scheduledFor: new Date('2026-12-13T16:00:00Z'),
  deliveryMethod: 'sms' as const,
  deliveryAddress: '+15550100100',
};

describe('guarded-reminder-gateway', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('delegates directly to reminder-scheduler when UNIFIED_ACTION_GATE is off', async () => {
    const env = { UNIFIED_ACTION_GATE: 'off' };

    const created = await dispatchGuardedReminder(sampleParams, { env });
    expect(created.id).toBe('rem-1');
    expect(reminderMocks.createReminder).toHaveBeenCalledTimes(1);

    const cancelled = await cancelGuardedReminder('rem-1', { env, userId: 'user-1' });
    expect(cancelled).toBe(true);
    expect(reminderMocks.cancelReminder).toHaveBeenCalledTimes(1);
  });

  it('blocks unverified or crisis-held writes before reminder-scheduler executes when flag is on', async () => {
    const env = { UNIFIED_ACTION_GATE: 'on' };
    const gate = new UnifiedActionGate();

    await expect(
      dispatchGuardedReminder(sampleParams, {
        env,
        gate,
        safety: { speakerVerified: false, actorKind: 'unverified' },
      })
    ).rejects.toThrow(/Nothing was sent/i);
    expect(reminderMocks.createReminder).not.toHaveBeenCalled();

    const cancelled = await cancelGuardedReminder('rem-1', {
      env,
      gate,
      userId: 'user-1',
      safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
    });
    expect(cancelled).toBe(false);
    expect(reminderMocks.cancelReminder).not.toHaveBeenCalled();
  });

  it('permits verified owner writes through UnifiedActionGate when flag is on', async () => {
    const env = { UNIFIED_ACTION_GATE: 'on' };
    const gate = new UnifiedActionGate();

    const created = await dispatchGuardedReminder(sampleParams, {
      env,
      gate,
      confirmed: true,
      safety: { speakerVerified: true, actorKind: 'owner' },
    });
    expect(created.id).toBe('rem-1');
    expect(reminderMocks.createReminder).toHaveBeenCalledTimes(1);
  });
});

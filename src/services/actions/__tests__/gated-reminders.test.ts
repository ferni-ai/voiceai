import { beforeEach, describe, expect, it, vi } from 'vitest';

const schedulerMocks = vi.hoisted(() => ({
  createReminder: vi.fn(),
  cancelReminder: vi.fn(),
}));

vi.mock('../../scheduling/reminder-scheduler.js', () => schedulerMocks);

import { cancelGatedReminder, createGatedReminder, UnifiedActionGate } from '../action-gate.js';

const OFF = { UNIFIED_ACTION_GATE: 'off' };
const ON = { UNIFIED_ACTION_GATE: 'on' };

const sampleParams = (userId = 'member-alice') => ({
  userId,
  message: 'Take vitamins',
  scheduledFor: new Date('2026-12-20T15:00:00Z'),
  deliveryMethod: 'voice_message' as const,
  deliveryAddress: '',
});

describe('createGatedReminder & cancelGatedReminder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    schedulerMocks.createReminder.mockImplementation(async (params) => ({
      id: 'rem_1',
      ...params,
      status: 'pending',
    }));
    schedulerMocks.cancelReminder.mockResolvedValue(true);
  });

  it('executes directly via legacy path when UNIFIED_ACTION_GATE=off (even for non-member/test IDs)', async () => {
    const gate = new UnifiedActionGate();

    const created = await createGatedReminder(sampleParams('anon:guest-123'), {
      env: OFF,
      gate,
    });
    expect(created.id).toBe('rem_1');
    expect(schedulerMocks.createReminder).toHaveBeenCalledTimes(1);

    const cancelled = await cancelGatedReminder('anon:guest-123', 'rem_1', {
      env: OFF,
      gate,
    });
    expect(cancelled).toBe(true);
    expect(schedulerMocks.cancelReminder).toHaveBeenCalledWith('rem_1');
    expect(gate.getAuditRecords()).toHaveLength(0);
  });

  it('records truthful owner, guest (family), and unverified actorKind in the audit ledger when enabled', async () => {
    const gate = new UnifiedActionGate();

    await createGatedReminder(sampleParams('member-alice'), {
      env: ON,
      gate,
      safety: { speakerVerified: true, actorKind: 'owner' },
    });

    await createGatedReminder(sampleParams('member-alice'), {
      env: ON,
      gate,
      safety: { speakerVerified: false, actorKind: 'guest' },
    });

    await createGatedReminder(sampleParams('member-alice'), {
      env: ON,
      gate,
      safety: { speakerVerified: false, actorKind: 'unverified' },
    });

    // Omitting safety must fail-truthfully to unverified, never spoof owner
    await cancelGatedReminder('member-alice', 'rem_1', {
      env: ON,
      gate,
    });

    const records = gate.getAuditRecords();
    expect(records).toHaveLength(4);
    expect(records.map((r) => [r.decision, r.tier, r.actorKind])).toEqual([
      ['allow', 'T1_REVERSIBLE_LOCAL', 'owner'],
      ['allow', 'T1_REVERSIBLE_LOCAL', 'guest'],
      ['allow', 'T1_REVERSIBLE_LOCAL', 'unverified'],
      ['allow', 'T1_REVERSIBLE_LOCAL', 'unverified'],
    ]);
  });

  it('blocks non-member IDs and safety holds (minorHeld, erasing, activeCrisis, calleeSpeaker) when enabled', async () => {
    const gate = new UnifiedActionGate();

    await expect(
      createGatedReminder(sampleParams('anon:not-a-member'), {
        env: ON,
        gate,
        safety: { speakerVerified: false, actorKind: 'unverified' },
      })
    ).rejects.toThrow(/BLOCKED_NO_OWNER/);

    await expect(
      createGatedReminder(sampleParams('member-alice'), {
        env: ON,
        gate,
        safety: { speakerVerified: true, actorKind: 'owner', minorHeld: true },
      })
    ).rejects.toThrow(/BLOCKED_MINOR_HELD/);

    await expect(
      createGatedReminder(sampleParams('member-alice'), {
        env: ON,
        gate,
        safety: { speakerVerified: true, actorKind: 'owner', erasing: true },
      })
    ).rejects.toThrow(/BLOCKED_ERASING/);

    await expect(
      createGatedReminder(sampleParams('member-alice'), {
        env: ON,
        gate,
        safety: { speakerVerified: true, actorKind: 'owner', activeCrisis: true },
      })
    ).rejects.toThrow(/BLOCKED_ACTIVE_CRISIS/);

    const blockedCancel = await cancelGatedReminder('member-alice', 'rem_1', {
      env: ON,
      gate,
      safety: { calleeSpeaker: true },
    });
    expect(blockedCancel).toBe(false);

    expect(schedulerMocks.createReminder).not.toHaveBeenCalled();
    expect(schedulerMocks.cancelReminder).not.toHaveBeenCalled();

    const reasons = gate.getAuditRecords().map((r) => r.reasonCode);
    expect(reasons).toEqual([
      'BLOCKED_NO_OWNER',
      'BLOCKED_MINOR_HELD',
      'BLOCKED_ERASING',
      'BLOCKED_ACTIVE_CRISIS',
      'BLOCKED_CALLEE_SPEAKER',
    ]);
  });
});

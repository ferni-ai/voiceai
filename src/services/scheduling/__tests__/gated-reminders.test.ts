/**
 * createGatedReminder / cancelGatedReminder live beside createReminder, the reminder-store owner
 * (apps/cli/src/commands/quality/decisions.ts), and run the real scheduler: only its I/O edges
 * (Firestore, calendar, senders) are stubbed. UNIFIED_ACTION_GATE off: straight to the scheduler,
 * no audit. On: one T1 audit record per call, with the speaker the caller passed (never 'owner'
 * by default), and a refused call leaves the schedule untouched.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => null }));
vi.mock('../../calendar/calendar-bridge.js', () => ({
  syncReminderToCalendar: vi.fn(async () => ({ success: false })),
  syncScheduledCallToCalendar: vi.fn(async () => ({ success: false })),
  syncScheduledEmailToCalendar: vi.fn(async () => ({ success: false })),
  syncScheduledTextToCalendar: vi.fn(async () => ({ success: false })),
  removeCalendarSyncedItem: vi.fn(async () => undefined),
}));
vi.mock('../../communication-service.js', () => ({
  sendEmail: vi.fn(),
  sendSMS: vi.fn(),
  textHeld: vi.fn(() => false),
}));
vi.mock('../../contacts/optimal-timing.js', () => ({ recordOutcome: vi.fn() }));

import { UnifiedActionGate } from '../../actions/action-gate.js';
import {
  cancelGatedReminder,
  createGatedReminder,
  getPendingReminders,
} from '../reminder-scheduler.js';

const OFF = { UNIFIED_ACTION_GATE: 'off' };
const ON = { UNIFIED_ACTION_GATE: 'on' };

let n = 0;
const sampleParams = (userId: string) => ({
  userId,
  message: 'Take vitamins',
  scheduledFor: new Date('2099-12-20T15:00:00Z'),
  deliveryMethod: 'voice_message' as const,
  deliveryAddress: '',
});
const freshMember = () => `member-${++n}`;

describe('createGatedReminder & cancelGatedReminder (reminder-store owner)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('UNIFIED_ACTION_GATE=off: schedules and cancels through the scheduler, no audit (even for non-member IDs)', async () => {
    const gate = new UnifiedActionGate();
    const userId = `anon:guest-${++n}`;
    expect(getPendingReminders(userId)).toHaveLength(0);

    const created = await createGatedReminder(sampleParams(userId), { env: OFF, gate });
    expect(getPendingReminders(userId).map((r) => r.id)).toEqual([created.id]);

    expect(await cancelGatedReminder(userId, created.id, { env: OFF, gate })).toBe(true);
    expect(getPendingReminders(userId)).toHaveLength(0);
    expect(gate.getAuditRecords()).toHaveLength(0);
  });

  it('gate on: records the real speaker (owner, guest, unverified) and defaults to unverified, never owner', async () => {
    const gate = new UnifiedActionGate();
    const userId = freshMember();

    await createGatedReminder(sampleParams(userId), {
      env: ON,
      gate,
      safety: { speakerVerified: true, actorKind: 'owner' },
    });
    await createGatedReminder(sampleParams(userId), {
      env: ON,
      gate,
      safety: { speakerVerified: false, actorKind: 'guest' },
    });
    const third = await createGatedReminder(sampleParams(userId), {
      env: ON,
      gate,
      safety: { speakerVerified: false, actorKind: 'unverified' },
    });
    expect(getPendingReminders(userId)).toHaveLength(3);

    // No safety passed: the gate must hear 'unverified', never a spoofed 'owner'.
    expect(await cancelGatedReminder(userId, third.id, { env: ON, gate })).toBe(true);
    expect(getPendingReminders(userId)).toHaveLength(2);

    expect(gate.getAuditRecords().map((r) => [r.decision, r.tier, r.actorKind])).toEqual([
      ['allow', 'T1_REVERSIBLE_LOCAL', 'owner'],
      ['allow', 'T1_REVERSIBLE_LOCAL', 'guest'],
      ['allow', 'T1_REVERSIBLE_LOCAL', 'unverified'],
      ['allow', 'T1_REVERSIBLE_LOCAL', 'unverified'],
    ]);
  });

  it('gate on: refuses non-members and safety holds, and the schedule is untouched', async () => {
    const gate = new UnifiedActionGate();
    const userId = freshMember();
    const kept = await createGatedReminder(sampleParams(userId), { env: OFF, gate });
    const stranger = `anon:not-a-member-${++n}`;

    await expect(
      createGatedReminder(sampleParams(stranger), {
        env: ON,
        gate,
        safety: { speakerVerified: false, actorKind: 'unverified' },
      })
    ).rejects.toThrow(/BLOCKED_NO_OWNER/);
    for (const [hold, reason] of [
      [{ minorHeld: true }, /BLOCKED_MINOR_HELD/],
      [{ erasing: true }, /BLOCKED_ERASING/],
      [{ activeCrisis: true }, /BLOCKED_ACTIVE_CRISIS/],
    ] as const) {
      await expect(
        createGatedReminder(sampleParams(userId), {
          env: ON,
          gate,
          safety: { speakerVerified: true, actorKind: 'owner', ...hold },
        })
      ).rejects.toThrow(reason);
    }
    expect(
      await cancelGatedReminder(userId, kept.id, { env: ON, gate, safety: { calleeSpeaker: true } })
    ).toBe(false);

    expect(getPendingReminders(stranger)).toHaveLength(0);
    expect(getPendingReminders(userId).map((r) => r.id)).toEqual([kept.id]);
    expect(gate.getAuditRecords().map((r) => r.reasonCode)).toEqual([
      'BLOCKED_NO_OWNER',
      'BLOCKED_MINOR_HELD',
      'BLOCKED_ERASING',
      'BLOCKED_ACTIVE_CRISIS',
      'BLOCKED_CALLEE_SPEAKER',
    ]);
  });
});

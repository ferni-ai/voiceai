/**
 * Unit tests for deterministic SMS quick-dismiss actions and non-PII itemRefs
 * persistence (Channel Comms Wave 0 PR C0.2).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const logSpies = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

const safeUpdateSpy = vi.hoisted(() =>
  vi.fn<(ref: unknown, data: Record<string, unknown>) => Promise<void>>(async () => undefined)
);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => logSpies,
  getLogger: () => ({ child: () => logSpies }),
}));

vi.mock('../../../utils/safe-firestore.js', () => ({
  safeUpdate: safeUpdateSpy,
}));

import {
  sanitizeItemRefs,
  type CheckinItemRef,
  type PendingQuickAction,
  type StoredCheckin,
} from '../checkin-replies.js';
import { handleQuickDismissSms } from '../sms-task-actions.js';
import {
  firestoreQuickDismissStore,
  type QuickDismissAction,
  type QuickDismissStore,
} from '../sms-task-actions-store.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOW = new Date('2026-12-10T15:00:00.000Z');
const PHONE = '+15555550199';
const UID = 'user-c02-test';
const SECRET_TITLE = 'Call divorce lawyer about settlement';
const ENV_ON = { SMS_QUICK_DISMISS_ACTIONS: 'on', LOG_HASH_SECRET: 'test-secret' };
const ENV_OFF = { SMS_QUICK_DISMISS_ACTIONS: 'off', LOG_HASH_SECRET: 'test-secret' };

function makeCheckin(overrides: Partial<StoredCheckin> = {}): StoredCheckin {
  return {
    id: 'chk-1',
    userId: UID,
    sessionId: 'morning-brief:2026-12-10',
    sentAt: '2026-12-10T13:00:00.000Z',
    question: 'Morning brief',
    status: 'sent',
    phoneLast4: '0199',
    phoneHash: 'hash-1',
    kind: 'morning-brief',
    refId: 'morning-brief:2026-12-10',
    personaId: 'alex-chen',
    itemRefs: [{ store: 'tasks', ref: 'task-1' }],
    ...overrides,
  };
}

function makeFakeStore(initialCheckins: StoredCheckin[]) {
  const checkins = initialCheckins.map((c) => ({ ...c }));
  const applied: Array<{
    userId: string;
    refs: readonly CheckinItemRef[];
    action: QuickDismissAction;
    snoozeMs?: number;
  }> = [];
  const pendingWrites: Array<{ checkinId: string; pending: PendingQuickAction | null }> = [];

  const store: QuickDismissStore = {
    recentCheckins: vi.fn(async () => checkins.map((c) => ({ ...c }))),
    setPendingAction: vi.fn(async (checkinId, pending) => {
      pendingWrites.push({ checkinId, pending });
      const target = checkins.find((c) => c.id === checkinId);
      if (target) target.pendingQuickAction = pending;
    }),
    applyAction: vi.fn(async (userId, refs, action, _now, snoozeMs) => {
      applied.push({ userId, refs, action, snoozeMs });
      return refs.length;
    }),
  };

  return { store, applied, pendingWrites };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('sanitizeItemRefs', () => {
  it('keeps only non-PII store + ref fields and strips titles or invalid stores', () => {
    const rawInputs: Array<Record<string, string>> = [
      { store: 'tasks', ref: 'task-1', title: SECRET_TITLE },
      { store: 'tasks', ref: 'task-1' },
      { store: 'commitments', ref: 'comm-1' },
      { store: 'invalid', ref: 'x1' },
      { store: 'follow_ups', ref: '  ' },
    ];
    const clean = sanitizeItemRefs(rawInputs as unknown as CheckinItemRef[]);
    expect(clean).toEqual([
      { store: 'tasks', ref: 'task-1' },
      { store: 'commitments', ref: 'comm-1' },
    ]);
    expect(JSON.stringify(clean)).not.toContain(SECRET_TITLE);
  });
});

describe('handleQuickDismissSms', () => {
  it('returns null with zero store reads when flag is off', async () => {
    const { store } = makeFakeStore([makeCheckin()]);
    const reply = await handleQuickDismissSms(UID, PHONE, 'drop', {
      store,
      now: () => NOW,
      env: ENV_OFF,
    });
    expect(reply).toBeNull();
    expect(store.recentCheckins).not.toHaveBeenCalled();
  });

  it('handles done phrases and NEVER marks done on negated replies', async () => {
    await Promise.all(
      ['done', 'Done!', 'did it', 'finished', 'completed'].map(async (phrase) => {
        const { store, applied } = makeFakeStore([makeCheckin()]);
        const reply = await handleQuickDismissSms(UID, PHONE, phrase, {
          store,
          now: () => NOW,
          env: ENV_ON,
        });
        expect(reply).toBe('Got it, marked done.');
        expect(applied[0]?.action).toBe('done');
      })
    );

    await Promise.all(
      [
        'not done yet',
        "didn't do it",
        "haven't finished",
        "didn't finish",
        'not finished',
        'not completed',
        "don't drop",
      ].map(async (negated) => {
        const { store, applied } = makeFakeStore([makeCheckin()]);
        const reply = await handleQuickDismissSms(UID, PHONE, negated, {
          store,
          now: () => NOW,
          env: ENV_ON,
        });
        expect(reply).toBeNull();
        expect(applied).toHaveLength(0);
      })
    );
  });

  it('handles drop and bounded snooze phrases (later, tomorrow, next week, snooze 2d, clamped)', async () => {
    await Promise.all(
      ['drop', 'delete', 'forget it', 'stop reminding me'].map(async (phrase) => {
        const { store, applied } = makeFakeStore([makeCheckin()]);
        const reply = await handleQuickDismissSms(UID, PHONE, phrase, {
          store,
          now: () => NOW,
          env: ENV_ON,
        });
        expect(reply).toBe("Dropped. Won't bring it up again.");
        expect(applied[0]?.action).toBe('drop');
      })
    );

    const snoozeCases: Array<[string, number, string]> = [
      ['snooze 0h', HOUR_MS, "Snoozed. I'll circle back later today."],
      ['snooze 0d', HOUR_MS, "Snoozed. I'll circle back later today."],
      ['later', 4 * HOUR_MS, "Snoozed. I'll circle back later today."],
      ['snooze', DAY_MS, "Snoozed. I'll circle back tomorrow."],
      ['tomorrow', DAY_MS, "Snoozed. I'll circle back tomorrow."],
      ['snooze 2d', 2 * DAY_MS, "Snoozed. I'll circle back in 2 days."],
      ['next week', 7 * DAY_MS, "Snoozed. I'll circle back next week."],
      ['snooze 999d', 14 * DAY_MS, "Snoozed. I'll circle back in 14 days."],
    ];
    await Promise.all(
      snoozeCases.map(async ([phrase, expectedMs, expectedReply]) => {
        const { store, applied } = makeFakeStore([makeCheckin()]);
        const reply = await handleQuickDismissSms(UID, PHONE, phrase, {
          store,
          now: () => NOW,
          env: ENV_ON,
        });
        expect(reply).toBe(expectedReply);
        expect(applied[0]).toMatchObject({ action: 'snooze', snoozeMs: expectedMs });
      })
    );
  });

  it('disambiguates multi-item brief and executes on numbered reply or drop all', async () => {
    const refs: CheckinItemRef[] = [
      { store: 'tasks', ref: 'task-1' },
      { store: 'commitments', ref: 'comm-2' },
    ];
    const { store, applied, pendingWrites } = makeFakeStore([makeCheckin({ itemRefs: refs })]);

    const prompt = await handleQuickDismissSms(UID, PHONE, 'drop', {
      store,
      now: () => NOW,
      env: ENV_ON,
    });
    expect(prompt).toBe("Which one — 1 or 2? Or reply 'drop all'.");
    expect(applied).toHaveLength(0);
    expect(pendingWrites).toHaveLength(1);

    const afterIndex = await handleQuickDismissSms(UID, PHONE, '1', {
      store,
      now: () => NOW,
      env: ENV_ON,
    });
    expect(afterIndex).toBe("Dropped. Won't bring it up again.");
    expect(applied[0]).toEqual({
      userId: UID,
      refs: [{ store: 'tasks', ref: 'task-1' }],
      action: 'drop',
      snoozeMs: undefined,
    });
    expect(pendingWrites[1]?.pending).toBeNull();

    const numbered = await handleQuickDismissSms(UID, PHONE, 'done 2', {
      store,
      now: () => NOW,
      env: ENV_ON,
    });
    expect(numbered).toBe('Got it, marked done.');
    expect(applied[1]?.refs).toEqual([{ store: 'commitments', ref: 'comm-2' }]);

    const allReply = await handleQuickDismissSms(UID, PHONE, 'drop all', {
      store,
      now: () => NOW,
      env: ENV_ON,
    });
    expect(allReply).toBe("Dropped all 2. Won't bring them up again.");
    expect(applied[2]?.refs).toEqual(refs);
  });

  it('ignores bare index without pending prompt and ignores checkins older than 24h', async () => {
    const multi = makeFakeStore([
      makeCheckin({
        itemRefs: [
          { store: 'tasks', ref: 'task-1' },
          { store: 'tasks', ref: 'task-2' },
        ],
      }),
    ]);
    expect(
      await handleQuickDismissSms(UID, PHONE, '1', {
        store: multi.store,
        now: () => NOW,
        env: ENV_ON,
      })
    ).toBeNull();
    expect(multi.applied).toHaveLength(0);

    const stale = makeFakeStore([makeCheckin({ sentAt: '2026-12-09T14:59:59.000Z' })]);
    expect(
      await handleQuickDismissSms(UID, PHONE, 'drop', {
        store: stale.store,
        now: () => NOW,
        env: ENV_ON,
      })
    ).toBeNull();
    expect(stale.applied).toHaveLength(0);
  });

  it('never logs PII (phone numbers, SMS body text, or task titles)', async () => {
    const { store } = makeFakeStore([
      makeCheckin({
        question: `Morning brief: ${SECRET_TITLE}`,
        itemRefs: [{ store: 'tasks', ref: 'task-1' }],
      }),
    ]);
    await handleQuickDismissSms(UID, PHONE, 'stop reminding me', {
      store,
      now: () => NOW,
      env: ENV_ON,
    });
    const allLogs = JSON.stringify([
      ...logSpies.info.mock.calls,
      ...logSpies.warn.mock.calls,
      ...logSpies.error.mock.calls,
      ...logSpies.debug.mock.calls,
    ]);
    expect(allLogs).not.toContain(PHONE);
    expect(allLogs).not.toContain('stop reminding me');
    expect(allLogs).not.toContain(SECRET_TITLE);
  });
});

describe('firestoreQuickDismissStore safe mutations', () => {
  it('uses safeUpdate for tasks, follow_ups, and commitments without raw writes', async () => {
    const userDocRef = {
      path: `bogle_users/${UID}`,
      get: vi.fn(async () => ({
        exists: true,
        data: () => ({
          productivityData: {
            tasks: [
              { id: 't1', title: SECRET_TITLE, status: 'pending' },
              { id: 't2', title: 'Other task', status: 'pending' },
            ],
          },
        }),
      })),
      collection: vi.fn((name: string) => ({
        doc: vi.fn((id: string) => ({
          path: `bogle_users/${UID}/${name}/${id}`,
          get: vi.fn(async () => ({ exists: true })),
        })),
      })),
    };
    const fakeDb = {
      collection: vi.fn(() => ({ doc: vi.fn(() => userDocRef) })),
    };

    const store = firestoreQuickDismissStore(() => fakeDb as never);
    const mutated = await store.applyAction(
      UID,
      [
        { store: 'tasks', ref: 't1' },
        { store: 'follow_ups', ref: 'f1' },
        { store: 'commitments', ref: 'c1' },
      ],
      'drop',
      NOW
    );

    expect(mutated).toBe(3);
    expect(safeUpdateSpy).toHaveBeenCalledTimes(3);
    const taskUpdate = safeUpdateSpy.mock.calls[0]?.[1];
    const tasks = taskUpdate?.['productivityData.tasks'] as Array<Record<string, unknown>>;
    expect(tasks[0]?.status).toBe('cancelled');
    expect(tasks[0]?.dismissedAt).toBe(NOW.toISOString());
    expect(tasks[1]?.status).toBe('pending');
    expect(safeUpdateSpy.mock.calls[1]?.[1]).toMatchObject({ status: 'released' });
    expect(safeUpdateSpy.mock.calls[2]?.[1]).toMatchObject({
      status: 'cancelled',
      closedVia: 'sms',
    });
  });
});

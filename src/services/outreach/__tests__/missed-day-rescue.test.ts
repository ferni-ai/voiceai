/**
 * MISSED_DAY_RESCUE (#6542): the day after one missed planned day, the note is about coming
 * back today, never about the miss. Off, the daily job's setback step is the old one.
 * Fictional user ids and habits.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  loadUserData: vi.fn(async () => undefined),
  getUserHabits: vi.fn((): unknown[] => []),
  getUserHabitLogs: vi.fn((): unknown[] => []),
}));
const maya = vi.hoisted(() => ({
  checkSetbackRecoveryNeeded: vi.fn(async (): Promise<unknown[]> => []),
  publishSetbackRecoveryTrigger: vi.fn(async () => true),
}));
const publisher = vi.hoisted(() => ({
  publishOutreachTrigger: vi.fn(async (_trigger: Published) => ({
    success: true,
    triggerId: 't-1',
  })),
}));
const safety = vi.hoisted(() => ({
  crisisQuietNow: vi.fn(async (): Promise<boolean> => false),
}));
vi.mock('../../safety/index.js', () => safety);
const logged = vi.hoisted(() => [] as string[]);
vi.mock('../../../utils/safe-logger.js', async (orig) => {
  const real = await orig<typeof import('../../../utils/safe-logger.js')>();
  const record = (fields: unknown, message?: string): void =>
    void logged.push(JSON.stringify(fields) + (message ?? ''));
  return {
    ...real,
    createLogger: () => ({ info: record, warn: record, error: record, debug: record }),
  };
});
vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => ({}) }));
vi.mock('../../stores/productivity-store.js', () => ({ getProductivityStore: () => store }));
vi.mock('../maya-habit-outreach.js', () => maya);
vi.mock('../trigger-publisher.js', () => publisher);

import type { HabitData, HabitLogData } from '../../stores/productivity-store.js';
import { sendSetbackOrRescue } from '../missed-day-rescue.js';

interface Published {
  userId: string;
  type: string;
  reason: string;
  context: { metadata: Record<string, unknown> };
}

const ON = { MISSED_DAY_RESCUE: 'on' };
/** Wednesday 22 Jan 2025, 10:00 local. */
const NOW = new Date(2025, 0, 22, 10);

function habit(over: Partial<HabitData> = {}): HabitData {
  return {
    id: 'h-walk',
    name: 'evening walk',
    category: 'health',
    frequency: 'daily',
    targetPerDay: 1,
    isActive: true,
    createdAt: new Date(2024, 11, 1).toISOString(),
    updatedAt: new Date(2024, 11, 1).toISOString(),
    ...over,
  };
}

/** Done logs on these January 2025 days. */
function doneOn(...days: number[]): HabitLogData[] {
  return days.map((d) => ({
    id: `l-${d}`,
    habitId: 'h-walk',
    date: new Date(2025, 0, d, 8).toISOString(),
    completed: true,
    count: 1,
  }));
}

/** Runs the 10 AM step with the flag on; the note published, or null. */
async function rescue(
  habits: HabitData[],
  logs: HabitLogData[],
  now = NOW
): Promise<Published | null> {
  store.getUserHabits.mockReturnValue(habits);
  store.getUserHabitLogs.mockReturnValue(logs);
  const type = await sendSetbackOrRescue('user-test-1', 10, now, ON);
  const call = publisher.publishOutreachTrigger.mock.calls.at(-1);
  return type === 'missed_day_rescue' && call ? call[0] : null;
}

afterEach(() => {
  vi.clearAllMocks();
  maya.checkSetbackRecoveryNeeded.mockResolvedValue([]);
  safety.crisisQuietNow.mockResolvedValue(false);
});

describe('MISSED_DAY_RESCUE=on: when the rescue goes out', () => {
  it('rescues a daily habit the day after its first miss, tagged for measuring returns', async () => {
    const note = await rescue([habit()], doneOn(18, 19, 20));
    expect(note).toMatchObject({
      userId: 'user-test-1',
      type: 'habit_check',
      context: {
        metadata: { habitId: 'h-walk', outreachType: 'missed_day_rescue' },
      },
    });
    expect(maya.checkSetbackRecoveryNeeded).not.toHaveBeenCalled();
  });

  it('leaves it alone when it was done yesterday or already today', async () => {
    expect(await rescue([habit()], doneOn(19, 20, 21))).toBeNull();
    expect(await rescue([habit()], doneOn(19, 20, 22))).toBeNull();
  });

  it('rescues only the first miss, not the second day in a row', async () => {
    expect(await rescue([habit()], doneOn(18, 19))).toBeNull();
  });

  it('needs a routine: done at least twice in the week before', async () => {
    expect(await rescue([habit()], doneOn(20))).toBeNull();
  });

  it('skips inactive habits', async () => {
    expect(await rescue([habit({ isActive: false })], doneOn(18, 19, 20))).toBeNull();
  });

  it('counts only planned days for a custom schedule', async () => {
    const monWedFri = habit({ frequency: 'custom', customDays: [1, 3, 5] });
    // Tuesday the 21st was a day off: nothing was missed.
    expect(await rescue([monWedFri], doneOn(17, 20))).toBeNull();
    // Wednesday the 22nd was missed after Friday and Monday were done.
    const thursday = new Date(2025, 0, 23, 10);
    expect(await rescue([monWedFri], doneOn(17, 20), thursday)).not.toBeNull();
  });
});

describe('MISSED_DAY_RESCUE=on: what the note says', () => {
  // The 23rd, 24th and 25th pick each of the three lines once.
  it.each([1, 2, 3])(
    'names the habit and today, with no count, streak or miss (%i)',
    async (day) => {
      const now = new Date(2025, 0, 22 + day, 10);
      const note = await rescue([habit()], doneOn(18 + day, 19 + day, 20 + day), now);
      expect(note?.reason).toContain('"evening walk"');
      expect(note?.reason).toMatch(/\btoday\b/i);
      expect(note?.reason).not.toMatch(/\d|miss|streak|broke|days|since|again/i);
    }
  );

  it('a longer setback gets the come-back words, not the count of days', async () => {
    maya.checkSetbackRecoveryNeeded.mockResolvedValue([
      { habitId: 'h-walk', habitName: 'evening walk', daysMissed: 4, previousStreak: 9 },
    ]);
    store.getUserHabits.mockReturnValue([habit()]);
    store.getUserHabitLogs.mockReturnValue(doneOn(10, 11, 12));
    expect(await sendSetbackOrRescue('user-test-1', 10, NOW, ON)).toBe('setback_recovery');
    expect(maya.publishSetbackRecoveryTrigger).not.toHaveBeenCalled();
    const note = publisher.publishOutreachTrigger.mock.calls.at(-1)?.[0];
    expect(note?.reason).toContain('"evening walk"');
    expect(note?.reason).not.toMatch(/\d|miss|streak|days/i);
    expect(note?.context.metadata.outreachType).toBe('setback_recovery');
  });
});

describe('MISSED_DAY_RESCUE=on: after a crisis', () => {
  it('holds the note inside the quiet window', async () => {
    safety.crisisQuietNow.mockResolvedValue(true);
    expect(await rescue([habit()], doneOn(18, 19, 20))).toBeNull();
    expect(publisher.publishOutreachTrigger).not.toHaveBeenCalled();
    expect(safety.crisisQuietNow).toHaveBeenCalledWith({}, 'user-test-1');
  });

  it('holds the note when the crisis record cannot be read', async () => {
    safety.crisisQuietNow.mockRejectedValue(new Error('firestore unavailable'));
    expect(await rescue([habit()], doneOn(18, 19, 20))).toBeNull();
    expect(publisher.publishOutreachTrigger).not.toHaveBeenCalled();
  });

  it('the held note logs no crisis word, level, reason or session', async () => {
    logged.length = 0;
    safety.crisisQuietNow.mockResolvedValue(true);
    expect(await rescue([habit()], doneOn(18, 19, 20))).toBeNull();
    safety.crisisQuietNow.mockRejectedValue(new Error('crisis_events read failed: level high'));
    expect(await rescue([habit()], doneOn(18, 19, 20))).toBeNull();
    expect(logged.length).toBeGreaterThan(0);
    for (const line of logged) {
      expect(line).not.toMatch(/crisis|suicid|self.?harm|level|risk|reason|session/i);
    }
  });

  it('holds a longer setback too', async () => {
    safety.crisisQuietNow.mockResolvedValue(true);
    maya.checkSetbackRecoveryNeeded.mockResolvedValue([
      { habitId: 'h-walk', habitName: 'evening walk', daysMissed: 4, previousStreak: 9 },
    ]);
    store.getUserHabits.mockReturnValue([habit()]);
    store.getUserHabitLogs.mockReturnValue(doneOn(10, 11, 12));
    expect(await sendSetbackOrRescue('user-test-1', 10, NOW, ON)).toBeNull();
    expect(publisher.publishOutreachTrigger).not.toHaveBeenCalled();
  });
});

describe('MISSED_DAY_RESCUE off', () => {
  it('runs the old setback step only from 14:00 to 17:00', async () => {
    maya.checkSetbackRecoveryNeeded.mockResolvedValue([
      { habitId: 'h-walk', habitName: 'evening walk', daysMissed: 4, previousStreak: 9 },
    ]);
    store.getUserHabits.mockReturnValue([habit()]);
    store.getUserHabitLogs.mockReturnValue(doneOn(18, 19, 20));
    expect(await sendSetbackOrRescue('user-test-1', 10, NOW, {})).toBeNull();
    expect(maya.checkSetbackRecoveryNeeded).not.toHaveBeenCalled();
    expect(await sendSetbackOrRescue('user-test-1', 15, NOW, {})).toBe('setback_recovery');
    expect(maya.publishSetbackRecoveryTrigger).toHaveBeenCalledWith(
      'user-test-1',
      'h-walk',
      'evening walk',
      4,
      9
    );
    expect(publisher.publishOutreachTrigger).not.toHaveBeenCalled();
  });
});

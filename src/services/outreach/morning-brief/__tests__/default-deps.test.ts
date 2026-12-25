/**
 * The brief's readers keep to the person's own day, not the server's UTC one.
 */
import { describe, expect, it, vi } from 'vitest';

const getEventsForDay = vi.fn();
vi.mock('../../../calendar/calendar-service.js', () => ({ getEventsForDay }));
vi.mock('../../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));
vi.mock('../../../../memory/recall/forget.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  forgottenTopicsOrNull: async () => null,
}));

const event = (id: string, iso: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: id,
  startTime: new Date(iso),
  endTime: new Date(iso),
  isAllDay: false,
  status: 'confirmed',
  ...extra,
});

describe('readDay', () => {
  it("keeps the calendar to today in their zone, across the server's UTC days", async () => {
    // 08:05 in Chicago on 18 Oct is 13:05 UTC. A 7pm dinner there is 00:00 UTC on the 19th.
    const now = new Date('2026-10-18T13:05:00Z');
    getEventsForDay.mockImplementation(async (_u: string, d: Date) => {
      const utcDay = d.toISOString().slice(0, 10);
      if (utcDay === '2026-10-18') return [event('standup', '2026-10-18T15:00:00Z')];
      if (utcDay === '2026-10-19')
        return [
          event('dinner', '2026-10-19T00:00:00Z'),
          event('tomorrow', '2026-10-19T14:00:00Z'),
          event('cancelled', '2026-10-19T01:00:00Z', { status: 'cancelled' }),
        ];
      return [event('yesterday', '2026-10-17T20:00:00Z')];
    });
    const { readDay } = await import('../default-deps.js');

    const day = await readDay('uid-seth', {}, 'America/Chicago', now);

    expect(day.events.map((e) => e.title)).toEqual(['standup', 'dinner']);
    // No forget list could be read: no commitments, the privacy-safe side.
    expect(day.commitments).toEqual([]);
  });
});

describe('openTasks', () => {
  const NOW = new Date('2026-10-18T13:05:00Z');
  const agoDays = (d: number): string => new Date(NOW.getTime() - d * 86_400_000).toISOString();
  const aheadHours = (h: number): string => new Date(NOW.getTime() + h * 3_600_000).toISOString();

  // #4990 replaced the old "soonest due first" order on purpose. These tasks come out differently under
  // the two orders, so the row fails if the old order comes back.
  it('lists up to three open tasks: due today or within 48h first, then most recently updated (no longer soonest due first)', async () => {
    const { openTasks } = await import('../default-deps.js');
    const tasks = [
      { title: 'Someday', status: 'pending' },
      { title: 'Done already', status: 'completed', dueDate: agoDays(1) },
      { title: 'Overdue two days', status: 'pending', dueDate: agoDays(2), updatedAt: agoDays(3) },
      {
        title: 'Due in 30 hours',
        status: 'pending',
        dueDate: aheadHours(30),
        updatedAt: agoDays(5),
      },
      {
        title: 'Due in four days',
        status: 'pending',
        dueDate: aheadHours(96),
        updatedAt: agoDays(6),
      },
      {
        title: 'Due in five days, touched today',
        status: 'in_progress',
        dueDate: aheadHours(120),
        updatedAt: aheadHours(-2),
      },
    ];
    const soonestDueFirst = ['Overdue two days', 'Due in 30 hours', 'Due in four days'];

    const listed = openTasks({ productivityData: { tasks } }, NOW);

    expect(listed).toEqual([
      'Due in 30 hours',
      'Due in five days, touched today',
      'Overdue two days',
    ]);
    expect(listed).not.toEqual(soonestDueFirst);
    expect(openTasks({}, NOW)).toEqual([]);
  });

  it('excludes tasks >7d overdue, >14d old undated, snoozed, or dismissed, and never sorts oldest-overdue first', async () => {
    const { openTasks, readDay } = await import('../default-deps.js');
    const tasks = [
      { id: 't-old-due', title: 'Ancient overdue', status: 'pending', dueDate: agoDays(10) },
      {
        id: 't-old-undated',
        title: 'Ancient undated',
        status: 'pending',
        createdAt: agoDays(25),
        updatedAt: agoDays(20),
      },
      {
        id: 't-snoozed',
        title: 'Snoozed task',
        status: 'pending',
        snoozedUntil: aheadHours(24),
        updatedAt: agoDays(1),
      },
      {
        id: 't-dismissed',
        title: 'Dismissed task',
        status: 'pending',
        dismissedAt: agoDays(1),
        updatedAt: agoDays(1),
      },
      {
        id: 't-overdue-5d',
        title: 'Overdue five days',
        status: 'pending',
        dueDate: agoDays(5),
        updatedAt: agoDays(6),
      },
      {
        id: 't-fresh-undated',
        title: 'Fresh undated',
        status: 'pending',
        createdAt: agoDays(3),
        updatedAt: agoDays(1),
      },
      {
        id: 't-due-soon',
        title: 'Due in 12 hours',
        status: 'in_progress',
        dueDate: aheadHours(12),
        updatedAt: agoDays(4),
      },
    ];
    expect(openTasks({ productivityData: { tasks } }, NOW, {}, 'America/Chicago')).toEqual([
      'Due in 12 hours',
      'Fresh undated',
      'Overdue five days',
    ]);

    getEventsForDay.mockResolvedValue([]);
    const day = await readDay(
      'uid-seth',
      { productivityData: { tasks } },
      'America/Chicago',
      NOW,
      {}
    );
    expect(day.tasks).toEqual(['Due in 12 hours', 'Fresh undated', 'Overdue five days']);
    expect(day.dropped).toEqual({ 'task-stale': 4 });
  });

  it('honors env-tunable TASK_OVERDUE_CUTOFF_DAYS and TASK_UNDATED_TTL_DAYS', async () => {
    const { openTasks } = await import('../default-deps.js');
    const tasks = [
      { id: 't1', title: 'Four days overdue', status: 'pending', dueDate: agoDays(4) },
      { id: 't2', title: 'Six days undated', status: 'pending', updatedAt: agoDays(6) },
    ];
    expect(
      openTasks(
        { productivityData: { tasks } },
        NOW,
        { TASK_OVERDUE_CUTOFF_DAYS: '3', TASK_UNDATED_TTL_DAYS: '5' },
        'America/Chicago'
      )
    ).toEqual([]);
  });
});

describe('readDay invites', () => {
  it("drops declined invites and marks others' unaccepted ones as invites", async () => {
    const now = new Date('2026-10-19T12:05:00Z');
    getEventsForDay.mockImplementation(async (_u: string, d: Date) =>
      d.toISOString().slice(0, 10) === '2026-10-19'
        ? [
            event('mine', '2026-10-19T14:00:00Z', { ownerResponse: 'organizer' }),
            event('accepted', '2026-10-19T15:00:00Z', { ownerResponse: 'accepted' }),
            event('pending', '2026-10-19T16:00:00Z', { ownerResponse: 'needsAction' }),
            event('maybe', '2026-10-19T17:00:00Z', { ownerResponse: 'tentative' }),
            event('declined', '2026-10-19T18:00:00Z', { ownerResponse: 'declined' }),
            event('ferni-own', '2026-10-19T19:00:00Z', { ownerResponse: 'organizer' }),
            event('unknown', '2026-10-19T20:00:00Z'),
          ]
        : []
    );
    const { readDay } = await import('../default-deps.js');
    const day = await readDay('uid-seth', {}, 'America/New_York', now);
    expect(day.events.map((e) => [e.title, e.invite])).toEqual([
      ['mine', false],
      ['accepted', false],
      ['pending', true],
      ['maybe', true],
      ['ferni-own', false],
      // No organizer data at all: shown by time only (fail closed).
      ['unknown', true],
    ]);
  });
});

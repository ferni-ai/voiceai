/**
 * Unit tests for scheduled zombie-task auto-archival (Channel Comms Wave 0 PR C0.2).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const logSpies = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => logSpies,
}));

import { runZombieTaskSweep, type ZombieTaskSweepStore, type ZombieTaskUserDoc } from '../index.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-10T12:00:00.000Z');
const SECRET_TITLE = 'Call divorce lawyer about settlement';

const daysAgo = (days: number): string => new Date(NOW.getTime() - days * DAY_MS).toISOString();

function makeMemoryStore(users: ZombieTaskUserDoc[]) {
  const saved = new Map<string, readonly unknown[]>();

  const store: ZombieTaskSweepStore = {
    fetchUsersPage: vi.fn(async (limit: number, cursor: string | null) => {
      const start = cursor ? users.findIndex((u) => u.userId === cursor) + 1 : 0;
      const slice = users.slice(start, start + limit);
      const nextCursor = slice.length > 0 ? slice[slice.length - 1].userId : null;
      return { users: slice, nextCursor };
    }),
    saveUserTasks: vi.fn(async (userId: string, updatedTasks: readonly unknown[]) => {
      saved.set(userId, updatedTasks);
    }),
  };

  return { store, saved };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('runZombieTaskSweep cutoff boundaries', () => {
  it('enforces 14d overdue boundary (> 14d archived, <= 14d preserved) and preserves history', async () => {
    const { store, saved } = makeMemoryStore([
      {
        userId: 'u-due',
        tasks: [
          {
            id: 't-13d',
            title: 'Recent due',
            status: 'pending',
            dueDate: daysAgo(13.5),
            updatedAt: daysAgo(2),
          },
          {
            id: 't-14d',
            title: 'Exact 14d',
            status: 'pending',
            dueDate: daysAgo(14),
            updatedAt: daysAgo(2),
          },
          {
            id: 't-15d',
            title: SECRET_TITLE,
            status: 'pending',
            dueDate: daysAgo(14.5),
            updatedAt: daysAgo(2),
          },
        ],
      },
    ]);

    const report = await runZombieTaskSweep({ store, now: NOW, dryRun: false });
    expect(report).toMatchObject({
      usersScanned: 1,
      usersUpdated: 1,
      tasksArchived: 1,
      archivedOverdue: 1,
      archivedUntouched: 0,
    });

    const updated = saved.get('u-due') as Array<Record<string, unknown>>;
    expect(updated[0]?.status).toBe('pending');
    expect(updated[1]?.status).toBe('pending');
    expect(updated[2]).toMatchObject({
      id: 't-15d',
      title: SECRET_TITLE,
      status: 'archived_stale',
      archivedReason: 'overdue',
      archivedAt: NOW.toISOString(),
    });
  });

  it('enforces 21d untouched boundary (> 21d archived, <= 21d preserved) and skips closed tasks', async () => {
    const { store, saved } = makeMemoryStore([
      {
        userId: 'u-idle',
        tasks: [
          {
            id: 't-20d',
            title: 'Touched 20.5d',
            status: 'in_progress',
            createdAt: daysAgo(30),
            updatedAt: daysAgo(20.5),
          },
          { id: 't-21d', title: 'Exact 21d', status: 'pending', createdAt: daysAgo(21) },
          {
            id: 't-22d',
            title: 'Stale idle',
            status: 'pending',
            createdAt: daysAgo(25),
            updatedAt: daysAgo(21.5),
          },
          { id: 't-done', title: 'Already done', status: 'completed', updatedAt: daysAgo(60) },
          { id: 't-cancel', title: 'Cancelled', status: 'cancelled', updatedAt: daysAgo(60) },
          { id: 't-arch', title: 'Archived', status: 'archived_stale', updatedAt: daysAgo(60) },
        ],
      },
    ]);

    const report = await runZombieTaskSweep({ store, now: NOW, dryRun: false });
    expect(report).toMatchObject({
      usersScanned: 1,
      usersUpdated: 1,
      tasksArchived: 1,
      archivedOverdue: 0,
      archivedUntouched: 1,
    });

    const updated = saved.get('u-idle') as Array<Record<string, unknown>>;
    expect(updated[0]?.status).toBe('in_progress');
    expect(updated[1]?.status).toBe('pending');
    expect(updated[2]).toMatchObject({
      id: 't-22d',
      status: 'archived_stale',
      archivedReason: 'untouched',
    });
    expect(updated[3]?.status).toBe('completed');
    expect(updated[4]?.status).toBe('cancelled');
    expect(updated[5]?.status).toBe('archived_stale');
  });

  it('supports dryRun without writing anything', async () => {
    const { store } = makeMemoryStore([
      {
        userId: 'u1',
        tasks: [{ id: 'z1', title: SECRET_TITLE, status: 'pending', createdAt: daysAgo(30) }],
      },
    ]);

    const report = await runZombieTaskSweep({ store, now: NOW, dryRun: true });
    expect(report.wasDryRun).toBe(true);
    expect(report.tasksArchived).toBe(1);
    expect(store.saveUserTasks).not.toHaveBeenCalled();
  });

  it('paginates bounded batches and logs zero PII', async () => {
    const { store, saved } = makeMemoryStore([
      {
        userId: 'u1',
        tasks: [{ id: 'z1', title: SECRET_TITLE, status: 'pending', dueDate: daysAgo(20) }],
      },
      {
        userId: 'u2',
        tasks: [{ id: 'f1', title: 'Fresh task', status: 'pending', updatedAt: daysAgo(2) }],
      },
      {
        userId: 'u3',
        tasks: [{ id: 'z2', title: 'Stale idle', status: 'pending', createdAt: daysAgo(25) }],
      },
    ]);

    const report = await runZombieTaskSweep({
      store,
      now: NOW,
      dryRun: false,
      pageSize: 2,
      maxUsers: 10,
    });

    expect(report).toMatchObject({
      usersScanned: 3,
      usersUpdated: 2,
      tasksArchived: 2,
      archivedOverdue: 1,
      archivedUntouched: 1,
      errorCount: 0,
    });
    expect(saved.size).toBe(2);

    const allLogs = JSON.stringify([
      ...logSpies.info.mock.calls,
      ...logSpies.warn.mock.calls,
      ...logSpies.error.mock.calls,
      ...logSpies.debug.mock.calls,
    ]);
    expect(allLogs).not.toContain(SECRET_TITLE);
    expect(allLogs).not.toContain('u1');
    expect(allLogs).not.toContain('u3');
  });

  it('skips cleanly when store is null (Firestore unavailable)', async () => {
    const report = await runZombieTaskSweep({ store: null, now: NOW });
    expect(report.skippedReason).toBe('firestore-unavailable');
    expect(report.usersScanned).toBe(0);
  });
});

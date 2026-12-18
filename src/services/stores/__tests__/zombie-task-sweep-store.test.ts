/**
 * Unit tests for the Firestore L4 adapter backing zombie-task-sweep-job.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const safeUpdateSpy = vi.hoisted(() =>
  vi.fn<(ref: unknown, data: Record<string, unknown>) => Promise<void>>(async () => undefined)
);

vi.mock('../../../utils/safe-firestore.js', () => ({
  safeUpdate: safeUpdateSpy,
}));

import { firestoreZombieTaskSweepStore } from '../zombie-task-sweep-store.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('firestoreZombieTaskSweepStore', () => {
  it('returns null when Firestore is unavailable', () => {
    expect(firestoreZombieTaskSweepStore(() => null)).toBeNull();
  });

  it('fetches paginated user docs and saves updated tasks via safeUpdate', async () => {
    const docs = [
      {
        id: 'u1',
        data: () => ({ productivityData: { tasks: [{ id: 't1', status: 'pending' }] } }),
      },
      { id: 'u2', data: () => ({}) },
    ];
    const makeQuery = (startIdx: number, limitN: number) => ({
      orderBy: () => makeQuery(startIdx, limitN),
      limit: (n: number) => makeQuery(startIdx, n),
      startAfter: (cursorId: string) => {
        const idx = docs.findIndex((d) => d.id === cursorId);
        return makeQuery(idx >= 0 ? idx + 1 : docs.length, limitN);
      },
      get: async () => ({ docs: docs.slice(startIdx, startIdx + limitN) }),
    });
    const fakeDb = {
      collection: vi.fn(() => ({
        ...makeQuery(0, 10),
        doc: vi.fn((id: string) => ({ path: `bogle_users/${id}` })),
      })),
    };

    const store = firestoreZombieTaskSweepStore(() => fakeDb as never);
    if (!store) throw new Error('expected store');
    const page1 = await store.fetchUsersPage(1, null);
    expect(page1).toEqual({
      users: [{ userId: 'u1', tasks: [{ id: 't1', status: 'pending' }] }],
      nextCursor: 'u1',
    });

    const page2 = await store.fetchUsersPage(1, page1.nextCursor);
    expect(page2).toEqual({
      users: [{ userId: 'u2', tasks: [] }],
      nextCursor: 'u2',
    });

    await store.saveUserTasks('u1', [{ id: 't1', status: 'archived_stale' }]);
    expect(safeUpdateSpy).toHaveBeenCalledWith(
      { path: 'bogle_users/u1' },
      { 'productivityData.tasks': [{ id: 't1', status: 'archived_stale' }] }
    );
  });
});

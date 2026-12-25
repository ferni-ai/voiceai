import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const batchWrites: Array<{ path: string; data: unknown }> = [];
const commitMock = vi.fn(async () => {});

vi.mock('../../../utils/firebase-admin-app.js', () => ({
  FieldValue: {
    serverTimestamp: () => 'SERVER_TIMESTAMP',
  },
  getAdminFirestore: () => ({
    collection: (col: string) => ({
      doc: (uid: string) => ({
        collection: (sub: string) => ({
          doc: (sys: string) => ({ path: `${col}/${uid}/${sub}/${sys}` }),
        }),
      }),
    }),
    batch: () => ({
      set: (ref: { path: string }, data: unknown) => {
        batchWrites.push({ path: ref.path, data });
      },
      commit: commitMock,
    }),
  }),
}));

import { cleanup, getSyncState, syncWrite } from '../cross-device-sync.js';

describe('cross-device-sync concurrent user isolation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    batchWrites.length = 0;
    commitMock.mockClear();
    cleanup();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('flushes debounced writes for both users without one cancelling the other timer', async () => {
    await syncWrite('user-a', 'trust-profile', { score: 10 });
    vi.advanceTimersByTime(100);
    await syncWrite('user-b', 'trust-profile', { score: 20 });

    // Each user sees only their own pending count
    expect(getSyncState('user-a').pendingChanges).toBe(1);
    expect(getSyncState('user-b').pendingChanges).toBe(1);

    // Advance past both 500ms debounce windows
    await vi.advanceTimersByTimeAsync(600);

    expect(commitMock).toHaveBeenCalledTimes(2);
    expect(batchWrites.map((w) => w.path).sort()).toEqual([
      'bogle_users/user-a/trust_profiles/trust-profile',
      'bogle_users/user-b/trust_profiles/trust-profile',
    ]);
    expect(getSyncState('user-a').pendingChanges).toBe(0);
    expect(getSyncState('user-b').pendingChanges).toBe(0);
  });
});

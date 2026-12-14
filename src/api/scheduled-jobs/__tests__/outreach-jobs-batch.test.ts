/**
 * Unit tests for Firestore WriteBatch handling in outreach scheduled jobs (AD-06).
 *
 * Proves handleResetWeeklyCounters creates a fresh WriteBatch after every 450
 * operations, never reuses a committed batch, never exceeds 450 ops per batch,
 * commits exact tails, and handles 0 / 1 / 450 / 451 / 900 / 901+ documents.
 */
import type { ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';

interface FakeDocRef {
  id: string;
  path: string;
}

interface RecordedBatch {
  updates: Array<{ ref: FakeDocRef; data: Record<string, unknown> }>;
  committed: boolean;
  commitCount: number;
}

const state = vi.hoisted(() => ({
  docs: [] as Array<{ id: string; ref: FakeDocRef }>,
  batches: [] as RecordedBatch[],
  failOnCommitIndex: -1,
}));

function makeFakeDb() {
  return {
    collectionGroup: vi.fn((name: string) => {
      if (name !== 'outreach_state') {
        throw new Error(`Unexpected collectionGroup: ${name}`);
      }
      return {
        get: vi.fn(async () => ({
          empty: state.docs.length === 0,
          size: state.docs.length,
          docs: state.docs,
        })),
      };
    }),
    batch: vi.fn(() => {
      const record: RecordedBatch = {
        updates: [],
        committed: false,
        commitCount: 0,
      };
      state.batches.push(record);
      const batchIndex = state.batches.length - 1;

      const batchObj = {
        update: vi.fn((ref: FakeDocRef, data: Record<string, unknown>) => {
          if (record.committed) {
            throw new Error('Cannot modify a WriteBatch that has been committed.');
          }
          record.updates.push({ ref, data });
          if (record.updates.length > 500) {
            throw new Error('WriteBatch exceeds Firestore 500-op limit.');
          }
          return batchObj;
        }),
        commit: vi.fn(async () => {
          if (record.committed) {
            throw new Error('Cannot commit a WriteBatch that has already been committed.');
          }
          if (state.failOnCommitIndex === batchIndex) {
            throw new Error('Simulated Firestore commit failure');
          }
          record.committed = true;
          record.commitCount++;
          return [];
        }),
      };
      return batchObj;
    }),
  };
}

const getAdminFirestore = vi.hoisted(() => vi.fn(() => makeFakeDb()));

vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore,
}));

import { handleResetWeeklyCounters } from '../outreach-jobs.js';

function seedDocs(count: number): void {
  state.docs = Array.from({ length: count }, (_, i) => ({
    id: `state_${i}`,
    ref: { id: `state_${i}`, path: `bogle_users/user_${i}/outreach_state/state_${i}` },
  }));
}

async function invokeReset(): Promise<{ status: number; body: Record<string, unknown> }> {
  const writeHead = vi.fn();
  const end = vi.fn();
  const res = {
    writeHead,
    setHeader: vi.fn(),
    end,
  } as unknown as ServerResponse;

  await handleResetWeeklyCounters(res);

  const status = (writeHead.mock.calls[0]?.[0] as number) ?? 0;
  const rawBody = (end.mock.calls[0]?.[0] as string) ?? '{}';
  return { status, body: JSON.parse(rawBody) as Record<string, unknown> };
}

describe('handleResetWeeklyCounters WriteBatch safety', () => {
  afterEach(() => {
    state.docs = [];
    state.batches = [];
    state.failOnCommitIndex = -1;
    getAdminFirestore.mockClear();
  });

  it.each([
    { total: 0, expectedChunks: [] },
    { total: 1, expectedChunks: [1] },
    { total: 450, expectedChunks: [450] },
    { total: 451, expectedChunks: [450, 1] },
    { total: 900, expectedChunks: [450, 450] },
    { total: 901, expectedChunks: [450, 450, 1] },
    { total: 1355, expectedChunks: [450, 450, 450, 5] },
  ])(
    'resets $total docs across fresh batches $expectedChunks without reusing any committed batch',
    async ({ total, expectedChunks }) => {
      seedDocs(total);

      const { status, body } = await invokeReset();

      expect(status).toBe(200);
      expect(body).toMatchObject({
        success: true,
        job: 'reset-weekly-counters',
        stats: { usersReset: total },
      });

      // Exact number of fresh WriteBatch instances allocated & committed once each
      expect(state.batches).toHaveLength(expectedChunks.length);
      expect(state.batches.map((b) => b.updates.length)).toEqual(expectedChunks);

      const updatedPaths = new Set<string>();
      for (const batch of state.batches) {
        expect(batch.committed).toBe(true);
        expect(batch.commitCount).toBe(1);
        expect(batch.updates.length).toBeGreaterThan(0);
        expect(batch.updates.length).toBeLessThanOrEqual(450);

        for (const op of batch.updates) {
          updatedPaths.add(op.ref.path);
          expect(op.data).toEqual({
            weeklyOutreachCount: 0,
            weekStartedAt: expect.any(String),
          });
        }
      }

      // Every single document updated exactly once
      expect(updatedPaths.size).toBe(total);
    }
  );

  it('returns 500 when a batch commit fails', async () => {
    seedDocs(500);
    state.failOnCommitIndex = 1;

    const { status, body } = await invokeReset();

    expect(status).toBe(500);
    expect(body).toMatchObject({
      success: false,
      error: 'Simulated Firestore commit failure',
    });
    expect(state.batches).toHaveLength(2);
    expect(state.batches[0]?.committed).toBe(true);
    expect(state.batches[1]?.committed).toBe(false);
  });
});

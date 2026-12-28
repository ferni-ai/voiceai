/**
 * Legacy commitment push guard (superhuman-jobs.ts when COACH_FOLLOW_THROUGH=off):
 * - 30-day createdAt staleness floor
 * - MAX_FOLLOW_UPS = 3 cap
 * - 2-day spacing + markFollowedUp write preventing daily loops.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DAY_MS = 24 * 60 * 60 * 1000;
const pushed = vi.fn(async (..._a: unknown[]) => ({ id: 'push-1' }));

interface MockCommitmentRow {
  id: string;
  data: Record<string, unknown>;
  updates: Array<Record<string, unknown>>;
}

let rows: MockCommitmentRow[] = [];

const emptyQuery = {
  where: () => emptyQuery,
  limit: () => emptyQuery,
  get: async () => ({ docs: [] }),
};

const commitmentsQuery = {
  where: () => commitmentsQuery,
  limit: () => commitmentsQuery,
  get: async () => ({
    docs: rows.map((row) => ({
      id: row.id,
      data: () => ({ ...row.data }),
      ref: {
        parent: { parent: { id: 'owner-uid' } },
        update: vi.fn(async (patch: Record<string, unknown>) => {
          row.data = { ...row.data, ...patch };
          row.updates.push(patch);
        }),
      },
    })),
  }),
};

vi.mock('../../../services/superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => ({
    collectionGroup: () => commitmentsQuery,
    collection: () => emptyQuery,
  }),
}));
vi.mock('../../../tasks/scheduled/wellbeing-jobs.js', () => ({
  runThinkingOfYouOutreach: async () => ({ usersProcessed: 0, outreachSent: 0, errors: 0 }),
}));
vi.mock('../../../services/outreach/outreach-orchestrator.js', () => ({
  getOutreachOrchestrator: () => ({ sendPushNotification: pushed }),
}));
vi.mock('../../../services/superhuman/proactive-milestone-detector.js', () => ({}));

const {
  handleBetterThanHumanOutreach,
  isLegacyCommitmentEligible,
  LEGACY_COMMITMENT_STALE_MS,
  LEGACY_MAX_FOLLOW_UPS,
} = await import('../superhuman-jobs.js');

async function runJob(): Promise<void> {
  const res = { writeHead: () => res, setHeader: () => undefined, end: () => undefined };
  await handleBetterThanHumanOutreach(res as never);
}

beforeEach(() => {
  pushed.mockClear();
  rows = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('legacy commitment push staleness, MAX_FOLLOW_UPS, and markFollowedUp', () => {
  it('skips commitments older than 30 days and commitments already at MAX_FOLLOW_UPS = 3', async () => {
    const now = Date.now();
    rows = [
      {
        id: 'c-stale',
        data: {
          description: 'run a 5k',
          status: 'active',
          createdAt: now - (LEGACY_COMMITMENT_STALE_MS + DAY_MS),
          followUpCount: 0,
        },
        updates: [],
      },
      {
        id: 'c-capped',
        data: {
          description: 'call the accountant',
          status: 'active',
          createdAt: now - 5 * DAY_MS,
          followUpCount: LEGACY_MAX_FOLLOW_UPS,
        },
        updates: [],
      },
    ];

    await runJob();
    expect(pushed).not.toHaveBeenCalled();
    expect(rows[0]?.updates).toEqual([]);
    expect(rows[1]?.updates).toEqual([]);
  });

  it('writes markFollowedUp on send and cannot loop on immediate or 4th follow-up runs', async () => {
    vi.useFakeTimers();
    const start = new Date('2026-12-01T14:00:00.000Z');
    vi.setSystemTime(start);

    rows = [
      {
        id: 'c-fresh',
        data: {
          description: 'stretch every morning',
          status: 'active',
          createdAt: start.getTime() - 2 * DAY_MS,
          followUpCount: 0,
        },
        updates: [],
      },
    ];

    // Run 1: sends push #1 and writes followUpCount=1 + lastFollowUp + followUpAfter
    await runJob();
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(rows[0]?.updates).toHaveLength(1);
    expect(rows[0]?.data).toMatchObject({
      followUpCount: 1,
      lastFollowUp: start.getTime(),
    });

    // Immediate retry (1h later): blocked by 2-day spacing -> 0 new pushes
    vi.setSystemTime(new Date(start.getTime() + 60 * 60 * 1000));
    await runJob();
    expect(pushed).toHaveBeenCalledTimes(1);

    // Day +3: push #2 (followUpCount -> 2)
    vi.setSystemTime(new Date(start.getTime() + 3 * DAY_MS));
    await runJob();
    expect(pushed).toHaveBeenCalledTimes(2);
    expect(rows[0]?.data.followUpCount).toBe(2);

    // Day +6: push #3 (followUpCount -> 3)
    vi.setSystemTime(new Date(start.getTime() + 6 * DAY_MS));
    await runJob();
    expect(pushed).toHaveBeenCalledTimes(3);
    expect(rows[0]?.data.followUpCount).toBe(3);

    // Day +10: capped at MAX_FOLLOW_UPS = 3 -> 0 new pushes forever
    vi.setSystemTime(new Date(start.getTime() + 10 * DAY_MS));
    await runJob();
    expect(pushed).toHaveBeenCalledTimes(3);
    const row = rows[0];
    expect(row).toBeDefined();
    expect(row && isLegacyCommitmentEligible(row.data, Date.now())).toBe(false);
  });
});

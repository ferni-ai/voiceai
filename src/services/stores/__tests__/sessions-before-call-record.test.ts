/**
 * The call record (conversations) starts in October 2026; calls before it left only a
 * summary. With SESSIONS_BEFORE_CALL_RECORD on, those count as sessions together, so
 * "days together" starts at the first real call (#6051).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DAY = 24 * 60 * 60 * 1000;
let calls: Array<Record<string, unknown>> = [];
let summaries: string[] = [];

vi.mock('../../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => ({
    collection: () => ({
      doc: () => ({
        collection: (name: string) => {
          if (name === 'summaries') {
            let before = Infinity;
            const query = {
              where: (_f: string, _op: string, iso: string) => ((before = Date.parse(iso)), query),
              select: () => query,
              orderBy: () => query,
              limit: () => query,
              get: async () => ({
                docs: summaries
                  .filter((t) => Date.parse(t) < before)
                  .map((timestamp) => ({ data: () => ({ timestamp }) })),
              }),
            };
            return query;
          }
          const query = {
            select: () => query,
            orderBy: () => query,
            limit: () => query,
            get: async () => ({ docs: calls.map((d) => ({ data: () => d })) }),
          };
          return query;
        },
      }),
    }),
  }),
}));

const { getSessionsTogether, clearSessionsTogetherCache, withEarlierSummaries } =
  await import('../sessions-together.js');

const callDaysAgo = (n: number) => {
  const start = new Date(Date.now() - n * DAY);
  return { startedAt: start, endedAt: new Date(+start + 600_000), userTurnCount: 3 };
};
const isoDaysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

beforeEach(() => {
  clearSessionsTogetherCache();
  calls = [callDaysAgo(70), callDaysAgo(10)];
  // Two calls from before the record, plus summaries of the two recorded calls
  summaries = [isoDaysAgo(360), isoDaysAgo(300), isoDaysAgo(70), isoDaysAgo(10)];
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('sessions before the call record', () => {
  it('counts the earlier summaries and starts at the first real call when on', async () => {
    vi.stubEnv('SESSIONS_BEFORE_CALL_RECORD', 'on');
    const together = await getSessionsTogether('u1');
    expect(together.count).toBe(4);
    expect(together.days).toHaveLength(4);
    expect(Math.round((Date.now() - together.firstAt!.getTime()) / DAY)).toBe(360);
  });

  it('counts only the call record when off', async () => {
    vi.stubEnv('SESSIONS_BEFORE_CALL_RECORD', 'off');
    const together = await getSessionsTogether('u1');
    expect(together.count).toBe(2);
    expect(Math.round((Date.now() - together.firstAt!.getTime()) / DAY)).toBe(70);
  });

  it('does not count a summary of a call already in the record twice', () => {
    const first = new Date(Date.now() - 70 * DAY);
    const value = {
      count: 2,
      days: ['a', 'b'],
      firstAt: first,
      lastAt: new Date(),
      inProgress: { count: 0, days: [] },
    };
    expect(withEarlierSummaries(value, [first.getTime(), Date.now()]).count).toBe(2);
  });

  it('counts every summary when there is no call record yet', () => {
    const empty = { count: 0, days: [], inProgress: { count: 0, days: [] } };
    const out = withEarlierSummaries(empty, [Date.now() - 5 * DAY, Date.now() - 2 * DAY], 'UTC');
    expect(out.count).toBe(2);
    expect(out.lastAt).toBeDefined();
  });
});

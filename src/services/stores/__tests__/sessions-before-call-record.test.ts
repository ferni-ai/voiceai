/**
 * The call record (conversations) starts in October 2026; calls before it left only a
 * summary. With SESSIONS_BEFORE_CALL_RECORD on, those count as sessions together, so
 * "days together" starts at the first real call (#6051).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DAY = 24 * 60 * 60 * 1000;
let calls: Array<Record<string, unknown>> = [];
let summaries: string[] = [];
let summariesFail = false;
/** The fields each summaries read asked for. */
let summarySelects: string[][] = [];

vi.mock('../../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => ({
    collection: () => ({
      doc: () => ({
        collection: (name: string) => {
          if (name === 'summaries') {
            let before = Infinity;
            const query = {
              where: (_f: string, _op: string, iso: string) => ((before = Date.parse(iso)), query),
              select: (...fields: string[]) => (summarySelects.push(fields), query),
              orderBy: () => query,
              limit: () => query,
              get: async () => {
                if (summariesFail) throw new Error('read failed');
                return {
                  docs: summaries
                    .filter((t) => Date.parse(t) < before)
                    .map((timestamp) => ({ data: () => ({ timestamp }) })),
                };
              },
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

const { getSessionsTogether, clearSessionsTogetherCache } = await import('../sessions-together.js');

const callDaysAgo = (n: number) => {
  const start = new Date(Date.now() - n * DAY);
  return { startedAt: start, endedAt: new Date(+start + 600_000), userTurnCount: 3 };
};
const isoDaysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

beforeEach(() => {
  clearSessionsTogetherCache();
  summariesFail = false;
  summarySelects = [];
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

  it('does not count a summary of a call already in the record twice', async () => {
    vi.stubEnv('SESSIONS_BEFORE_CALL_RECORD', 'on');
    summaries = [isoDaysAgo(70), isoDaysAgo(10)];
    expect((await getSessionsTogether('u1')).count).toBe(2);
  });

  it('counts every summary when there is no call record yet', async () => {
    vi.stubEnv('SESSIONS_BEFORE_CALL_RECORD', 'on');
    calls = [];
    summaries = [isoDaysAgo(5), isoDaysAgo(2)];
    const together = await getSessionsTogether('u1');
    expect(together.count).toBe(2);
    expect(together.lastAt).toBeDefined();
  });

  it('reads only the timestamp of each earlier summary, never its text', async () => {
    // forget-readers.ts lists this store as NOT_A_READER because it reads only summary
    // timestamps; a read that takes more fields must be classified again first.
    vi.stubEnv('SESSIONS_BEFORE_CALL_RECORD', 'on');
    expect((await getSessionsTogether('u1')).count).toBe(4);
    expect(summarySelects).toEqual([['timestamp']]);
  });

  it('counts the call record alone when the summaries cannot be read', async () => {
    vi.stubEnv('SESSIONS_BEFORE_CALL_RECORD', 'on');
    summariesFail = true;
    expect((await getSessionsTogether('u1')).count).toBe(2);
  });
});

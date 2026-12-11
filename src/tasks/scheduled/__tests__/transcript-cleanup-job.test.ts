/**
 * IM-04: TranscriptCleanupJob expires live `bogle_users/{uid}/summaries` past
 * the 365-day retention window (ISO string & Timestamp values), respects
 * `maxDeletesPerRun`, `underUser`, and `dryRun`, and logs zero PII.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);

vi.mock('../../../utils/safe-logger.js', () => {
  const rec =
    (level: string) =>
    (...args: unknown[]) => {
      logRecords.push({ level, args });
    };
  const logger = {
    debug: rec('debug'),
    info: rec('info'),
    warn: rec('warn'),
    error: rec('error'),
    child: () => logger,
  };
  return { getLogger: () => logger, createLogger: () => logger };
});

interface MockDoc {
  id: string;
  data: () => Record<string, unknown>;
  ref: {
    id: string;
    path: string;
    delete: ReturnType<typeof vi.fn>;
    parent: { parent: { id: string; parent: { id: string } } | null };
    collection: ReturnType<typeof vi.fn>;
  };
}

interface QueryLog {
  group: string;
  field: string;
  op: string;
  value: unknown;
  limit: number;
}

const state = vi.hoisted(() => ({
  queries: [] as QueryLog[],
  byGroup: {} as Record<string, { iso?: MockDoc[]; ts?: MockDoc[]; all?: MockDoc[] }>,
}));

vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: () => ({
    batch: () => ({ delete: vi.fn(), commit: vi.fn().mockResolvedValue(undefined) }),
    collectionGroup: (group: string) => {
      const q: QueryLog = { group, field: '', op: '', value: undefined, limit: 0 };
      const chain = {
        where: (field: string, op: string, value: unknown) => {
          q.field = field;
          q.op = op;
          q.value = value;
          return chain;
        },
        limit: (n: number) => {
          q.limit = n;
          return chain;
        },
        get: async () => {
          state.queries.push({ ...q });
          const bucket = state.byGroup[group];
          if (!bucket) return { docs: [] };
          const docs =
            group === 'summaries'
              ? typeof q.value === 'string'
                ? (bucket.iso ?? [])
                : (bucket.ts ?? [])
              : (bucket.all ?? []);
          return { docs: docs.slice(0, q.limit || docs.length) };
        },
      };
      return chain;
    },
  }),
}));

import { TranscriptCleanupJob } from '../transcript-cleanup-job.js';

function makeDoc(
  root: 'bogle_users' | 'elsewhere',
  uid: string,
  col: string,
  id: string,
  data: Record<string, unknown>,
  deleteImpl?: () => Promise<void>
): MockDoc {
  return {
    id,
    data: () => data,
    ref: {
      id,
      path: `${root}/${uid}/${col}/${id}`,
      delete: vi.fn(deleteImpl ?? (async () => undefined)),
      parent: { parent: { id: uid, parent: { id: root } } },
      collection: vi.fn(() => ({ get: vi.fn().mockResolvedValue({ docs: [] }) })),
    },
  };
}

describe('TranscriptCleanupJob live summaries expiry (IM-04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logRecords.length = 0;
    state.queries.length = 0;
    state.byGroup = {};
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('off by default: queries nothing and returns enabled: false with zero summary counts', async () => {
    const result = await new TranscriptCleanupJob().run({ dryRun: false });
    expect(result).toMatchObject({
      enabled: false,
      transcriptsDeleted: 0,
      summariesDeleted: 0,
      liveSummariesDeleted: 0,
      groupTranscriptsDeleted: 0,
    });
    expect(state.queries).toEqual([]);
  });

  it('expires ISO-string and Timestamp live summaries under bogle_users and skips non-user docs', async () => {
    vi.stubEnv('TRANSCRIPT_CLEANUP', 'on');
    const isoExpired = makeDoc('bogle_users', 'uid_secret_alpha', 'summaries', 'sum_iso_1', {
      timestamp: '2024-01-01T00:00:00.000Z',
      summary: 'CONFIDENTIAL_SUMMARY_TEXT_ALPHA',
    });
    const tsExpired = makeDoc('bogle_users', 'uid_secret_beta', 'summaries', 'sum_ts_1', {
      timestamp: new Date('2024-02-01T00:00:00.000Z'),
      summary: 'CONFIDENTIAL_SUMMARY_TEXT_BETA',
    });
    const stray = makeDoc('elsewhere', 'other_tenant', 'summaries', 'sum_stray', {
      timestamp: '2024-01-01T00:00:00.000Z',
    });
    const legacyExpired = makeDoc(
      'bogle_users',
      'uid_secret_alpha',
      'conversation_summaries',
      'leg_1',
      { createdAt: new Date('2024-01-01T00:00:00.000Z') }
    );

    state.byGroup = {
      conversation_summaries: { all: [legacyExpired] },
      summaries: { iso: [isoExpired, stray], ts: [tsExpired, isoExpired] },
    };

    const result = await new TranscriptCleanupJob().run({ dryRun: false });

    const summaryQueries = state.queries.filter((q) => q.group === 'summaries');
    expect(summaryQueries).toHaveLength(2);
    expect(summaryQueries[0]?.field).toBe('timestamp');
    expect(typeof summaryQueries[0]?.value).toBe('string');
    expect(summaryQueries[1]?.field).toBe('timestamp');
    expect(summaryQueries[1]?.value).toBeInstanceOf(Date);

    expect(isoExpired.ref.delete).toHaveBeenCalledTimes(1); // deduplicated across iso + ts
    expect(tsExpired.ref.delete).toHaveBeenCalledTimes(1);
    expect(legacyExpired.ref.delete).toHaveBeenCalledTimes(1);
    expect(stray.ref.delete).not.toHaveBeenCalled();

    expect(result).toMatchObject({
      enabled: true,
      summariesDeleted: 3,
      liveSummariesDeleted: 2,
      usersProcessed: 2,
    });

    const serializedLogs = JSON.stringify(logRecords);
    expect(serializedLogs).not.toContain('CONFIDENTIAL_SUMMARY_TEXT');
    expect(serializedLogs).not.toContain('uid_secret_alpha');
    expect(serializedLogs).not.toContain('uid_secret_beta');
  });

  it('bounds live summaries queries under maxDeletesPerRun', async () => {
    vi.stubEnv('TRANSCRIPT_CLEANUP', 'on');
    const docs = [1, 2, 3].map((i) =>
      makeDoc('bogle_users', `u${i}`, 'summaries', `sum_${i}`, {
        timestamp: '2024-01-01T00:00:00.000Z',
      })
    );
    state.byGroup = { summaries: { iso: docs, ts: [] } };

    const result = await new TranscriptCleanupJob().run({ dryRun: false, maxDeletesPerRun: 2 });
    const summaryQueries = state.queries.filter((q) => q.group === 'summaries');

    expect(summaryQueries).toHaveLength(1); // budget filled by ISO query, Timestamp query skipped
    expect(summaryQueries[0]?.limit).toBe(2);
    expect(result.liveSummariesDeleted).toBe(2);
    expect(result.summariesDeleted).toBe(2);
  });

  it('dryRun deletes nothing and handles delete errors without logging raw error PII', async () => {
    vi.stubEnv('TRANSCRIPT_CLEANUP', 'on');
    const failing = makeDoc(
      'bogle_users',
      'u_err',
      'summaries',
      'sum_fail',
      { timestamp: '2024-01-01T00:00:00.000Z' },
      async () => {
        throw new Error('PII_LEAK_IN_ERROR_MESSAGE_XYZ');
      }
    );
    const ok = makeDoc('bogle_users', 'u_ok', 'summaries', 'sum_ok', {
      timestamp: '2024-01-01T00:00:00.000Z',
    });
    state.byGroup = { summaries: { iso: [failing, ok], ts: [] } };

    const dry = await new TranscriptCleanupJob().run({ dryRun: true });
    expect(dry.liveSummariesDeleted).toBe(0);
    expect(failing.ref.delete).not.toHaveBeenCalled();

    const live = await new TranscriptCleanupJob().run({ dryRun: false });
    expect(live.liveSummariesDeleted).toBe(1);
    expect(live.errorCount).toBe(1);
    expect(JSON.stringify(logRecords)).not.toContain('PII_LEAK_IN_ERROR_MESSAGE_XYZ');
  });
});

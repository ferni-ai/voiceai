/**
 * Privacy, schema parity, strict enum allowlist, HMAC hashing, and account erasure
 * guarantees for `ferni_events.voice_trace_spans`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ ...logCalls, child: () => logCalls }),
  getLogger: () => ({ ...logCalls, child: () => logCalls }),
}));
vi.mock('../../identity/firebase-auth.js', () => ({ ensureFirebaseAdmin: () => false }));
vi.mock('../../outreach/outreach-intelligence.js', () => ({
  eraseUserOutreachData: vi.fn(async () => undefined),
}));

import { VOICE_SPAN_KINDS } from '../../../observability/tracing/span-attributes.js';
import { eraseUserRecord } from '../../platform/erase-user-record.js';
import {
  ERASABLE_TABLES,
  ERASURE_QUEUE,
  HOLD_MS,
  runBqErasure,
  type RunDml,
} from '../bq-erasure.js';
import {
  BQ_TABLES,
  bqHash,
  buildRow,
  emitEvent,
  flushBqEvents,
  setBqTransportForTests,
  type BqTable,
} from '../bq-events.js';
import { BQ_ENUMS, FIELD_VALUE } from '../bq-fields.js';

const ENV_ON = { BQ_EVENTS: 'on', LOG_HASH_SECRET: 'trace-privacy-secret', DEPLOY_ENV: 'prod' };
const NOW = new Date('2026-10-18T12:00:00Z');
const VALID_TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const VALID_SPAN_ID = '00f067aa0ba902b7';
const VALID_PARENT_ID = 'a1b2c3d4e5f60718';
const PII_CANARIES = ['Sam Rivera', '555-0199', 'sam@example.com'] as const;

type Doc = Record<string, unknown>;

function createFakeErasureDb(seed: Record<string, Doc>) {
  const docs = new Map<string, Doc>(Object.entries(seed));
  const under = (path: string) => [...docs.keys()].filter((p) => p.startsWith(`${path}/`));
  const docRef = (path: string) => ({
    path,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    update: async (d: Doc) => {
      if (!docs.has(path)) throw Object.assign(new Error('5 NOT_FOUND'), { code: 5 });
      docs.set(path, { ...docs.get(path), ...d });
    },
    listCollections: async () =>
      [...new Set(under(path).map((p) => p.slice(path.length + 1).split('/')[0]))].map((id) => ({
        id,
      })),
  });
  const tx = {
    get: async (r: { path: string }) => ({
      exists: docs.has(r.path),
      data: () => docs.get(r.path),
    }),
    set: (r: { path: string }, d: Doc) => void docs.set(r.path, { ...d }),
    update: (r: { path: string }, d: Doc) => void docs.set(r.path, { ...docs.get(r.path), ...d }),
    delete: (r: { path: string }) => void docs.delete(r.path),
  };
  const db = {
    runTransaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    collection: (name: string) => ({
      doc: (id: string) => docRef(`${name}/${id}`),
      where: (field: string, _op: string, value: string) => ({
        orderBy: () => ({
          limit: (n: number) => ({
            get: async () => ({
              docs: [...docs.entries()]
                .filter(
                  ([p, d]) =>
                    p.startsWith(`${name}/`) &&
                    p.split('/').length === 2 &&
                    typeof d[field] === 'string' &&
                    String(d[field]) <= value
                )
                .sort(([, a], [, b]) => String(a[field]).localeCompare(String(b[field])))
                .slice(0, n)
                .map(([p, d]) => ({ id: p.slice(name.length + 1), data: () => d })),
            }),
          }),
        }),
        limit: () => ({
          get: async () => {
            const hits = [...docs.entries()].filter(
              ([p, d]) =>
                p.startsWith(`${name}/`) && p.split('/').length === 2 && d[field] === value
            );
            return { empty: hits.length === 0, docs: hits.map(([p]) => ({ ref: docRef(p) })) };
          },
        }),
      }),
    }),
    recursiveDelete: vi.fn(async (ref: { path: string }) => {
      for (const p of [ref.path, ...under(ref.path)]) docs.delete(p);
    }),
  };
  return { db: db as unknown as FirebaseFirestore.Firestore, docs };
}

beforeEach(() => {
  logCalls.debug.mockClear();
  logCalls.info.mockClear();
  logCalls.warn.mockClear();
  logCalls.error.mockClear();
  setBqTransportForTests(null);
});

afterEach(() => {
  setBqTransportForTests(null);
  vi.unstubAllEnvs();
});

describe('voice_trace_spans schema and enum allowlist parity', () => {
  it('matches the BigQuery fixture schema and VOICE_SPAN_KINDS exactly', () => {
    const fixturePath = join(__dirname, 'fixtures/ferni_events/voice_trace_spans.json');
    const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as Array<{
      name: string;
      type: string;
      mode?: string;
    }>;
    const mirrored = Object.entries(BQ_TABLES.voice_trace_spans).map(
      ([name, col]: [string, string]) => ({
        name,
        type: col.replace(/[![\]]/g, ''),
        ...(col.endsWith('!') && { mode: 'REQUIRED' }),
        ...(col.endsWith('[]') && { mode: 'REPEATED' }),
      })
    );
    expect(mirrored).toEqual(fixture);
    expect([...BQ_ENUMS.stage]).toEqual([...VOICE_SPAN_KINDS]);
  });

  it('preserves valid allowlisted span fields and HMAC-hashes userId and sessionId', () => {
    const built = buildRow(
      'voice_trace_spans',
      {
        trace_id: VALID_TRACE_ID,
        span_id: VALID_SPAN_ID,
        parent_span_id: VALID_PARENT_ID,
        turn: 3,
        stage: 'tts_ttfb',
        platform: 'ios',
        persona: 'ferni',
        model: 'cartesia-sonic-3',
        duration_ms: 148.6,
        glass_to_glass_ms: 912.2,
        status: 'ok',
        error_code: 'none',
        sampled_reason: 'baseline',
      },
      { userId: 'uid-sam-42', sessionId: 'RM_session_99' },
      ENV_ON,
      NOW
    );

    expect(built).toEqual({
      row: {
        event_ts: '2026-10-18T12:00:00.000Z',
        env: 'prod',
        user_hash: bqHash('user', 'uid-sam-42', ENV_ON),
        session_hash: bqHash('session', 'RM_session_99', ENV_ON),
        trace_id: VALID_TRACE_ID,
        span_id: VALID_SPAN_ID,
        parent_span_id: VALID_PARENT_ID,
        turn: 3,
        stage: 'tts_ttfb',
        platform: 'ios',
        persona: 'ferni',
        model: 'cartesia-sonic-3',
        duration_ms: 149,
        glass_to_glass_ms: 912,
        status: 'ok',
        error_code: 'none',
        sampled_reason: 'baseline',
      },
    });
    const serialized = JSON.stringify(built);
    expect(serialized).not.toContain('uid-sam-42');
    expect(serialized).not.toContain('RM_session_99');
  });

  it('collapses unknown or free-text enum/id values to other', () => {
    const built = buildRow(
      'voice_trace_spans',
      {
        trace_id: 'not-a-trace-id-sam@example.com',
        span_id: '0000000000000000',
        parent_span_id: '555-0199',
        stage: 'Sam Rivera free-text stage',
        platform: 'smart-fridge',
        persona: 'custom-sam',
        model: 'fine-tuned-sam@example.com',
        status: 'crashed-hard',
        error_code: 'Error: user Sam Rivera 555-0199 failed',
        sampled_reason: 'manual-debug-sam@example.com',
      },
      {},
      ENV_ON,
      NOW
    );

    expect(built).toMatchObject({
      row: {
        trace_id: 'other',
        span_id: 'other',
        parent_span_id: 'other',
        stage: 'other',
        platform: 'other',
        persona: 'other',
        model: 'other',
        status: 'other',
        error_code: 'other',
        sampled_reason: 'other',
      },
    });
    const serialized = JSON.stringify(built);
    for (const token of PII_CANARIES) {
      expect(serialized).not.toContain(token);
    }
    expect(FIELD_VALUE.stage?.('llm_ttft')).toBe('llm_ttft');
    expect(FIELD_VALUE.error_code?.('provider_5xx')).toBe('provider_5xx');
  });

  it('refuses raw userId / user_hash fields and missing required span fields', () => {
    expect(
      buildRow(
        'voice_trace_spans',
        {
          trace_id: VALID_TRACE_ID,
          span_id: VALID_SPAN_ID,
          stage: 'llm_ttft',
          userId: 'uid-raw-1',
        },
        {},
        ENV_ON
      )
    ).toEqual({ refused: 'field userId' });

    expect(
      buildRow(
        'voice_trace_spans',
        {
          trace_id: VALID_TRACE_ID,
          span_id: VALID_SPAN_ID,
          stage: 'llm_ttft',
          user_hash: 'uid-raw-1',
        },
        {},
        ENV_ON
      )
    ).toEqual({ refused: 'field user_hash' });

    expect(
      buildRow(
        'voice_trace_spans',
        { trace_id: VALID_TRACE_ID, span_id: VALID_SPAN_ID },
        {},
        ENV_ON
      )
    ).toEqual({ refused: 'missing stage' });
  });

  it('streams voice_trace_spans through emitEvent without leaking PII in warnings', async () => {
    const sent: Array<{ table: BqTable; rows: Array<Record<string, unknown>> }> = [];
    setBqTransportForTests(async (table, rows) => {
      sent.push({ table, rows });
    });

    const ok = emitEvent(
      'voice_trace_spans',
      {
        trace_id: VALID_TRACE_ID,
        span_id: VALID_SPAN_ID,
        stage: 'llm_ttft',
        status: 'ok',
        duration_ms: 210,
      },
      { userId: 'Sam Rivera', sessionId: 'sam@example.com' },
      ENV_ON
    );
    expect(ok).toBe(true);

    // Trigger a refusal warning containing PII canary values to prove the logger drops them.
    const refused = emitEvent(
      'voice_trace_spans',
      {
        trace_id: VALID_TRACE_ID,
        span_id: VALID_SPAN_ID,
        stage: 'llm_ttft',
        transcript: 'Sam Rivera 555-0199 sam@example.com',
      } as never,
      { userId: 'Sam Rivera' },
      ENV_ON
    );
    expect(refused).toBe(false);

    await flushBqEvents();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.table).toBe('voice_trace_spans');
    expect(logCalls.warn).toHaveBeenCalled();

    const allLogs = JSON.stringify([logCalls.warn.mock.calls, logCalls.error.mock.calls, sent]);
    for (const token of PII_CANARIES) {
      expect(allLogs).not.toContain(token);
    }
  });
});

describe('voice_trace_spans BigQuery and account erasure parity', () => {
  it('registers voice_trace_spans in ERASABLE_TABLES and deletes it after eraseUserRecord()', async () => {
    expect(ERASABLE_TABLES).toContain('voice_trace_spans');

    vi.stubEnv('BQ_ERASURE', 'on');
    vi.stubEnv('LOG_HASH_SECRET', ENV_ON.LOG_HASH_SECRET);
    const userId = 'uid-erase-sam';
    const expectedHash = bqHash('user', userId, ENV_ON);
    expect(expectedHash).toMatch(/^[0-9a-f]{32}$/);

    const { db, docs } = createFakeErasureDb({
      [`bogle_users/${userId}`]: {},
      [`users/${userId}`]: {},
    });

    await eraseUserRecord(
      userId,
      db,
      [
        { collection: 'bogle_users', doc: 'uid' },
        { collection: 'users', doc: 'uid' },
      ],
      []
    );

    const queueKey = `${ERASURE_QUEUE}/${expectedHash}`;
    expect(docs.has(queueKey)).toBe(true);
    expect(JSON.stringify([...docs.entries()])).not.toContain(userId);

    const executed: Array<{ sql: string; hashes: readonly string[] }> = [];
    const runDml: RunDml = async (sql, hashes) => {
      executed.push({ sql, hashes });
    };

    const afterHold = new Date(Date.now() + HOLD_MS + 60_000);
    const result = await runBqErasure(db, { run: runDml, now: afterHold });

    expect(result).toEqual({
      due: 1,
      erased: 1,
      retrying: 0,
      failedTables: [],
      overdue: 0,
    });
    expect(executed).toContainEqual({
      sql: 'DELETE FROM `johnb-2025.ferni_events.voice_trace_spans` WHERE user_hash IN UNNEST(@hashes)',
      hashes: [expectedHash],
    });
    expect(docs.has(queueKey)).toBe(false);
  });
});

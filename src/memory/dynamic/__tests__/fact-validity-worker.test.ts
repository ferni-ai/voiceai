/**
 * Issue #4687 (A3): drives DeepExtractionWorker's real processJob ->
 * persistExtraction call line with MEMORY_VALIDITY on and off.
 *
 * - Flag ON: the dynamic_facts document written to Firestore carries validAt
 *   and invalidAt resolved in the caller's time zone.
 * - Flag OFF (both 'off' and unset): the dynamic_facts document is strictly
 *   equal to buildExtractionFirestoreWritePayloads without validity (no
 *   validAt or invalidAt keys present, not even undefined).
 *
 * Fictional caller (Riley Test) and invented lines.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

type SetOp = { path: string; data: Record<string, unknown>; options?: unknown };
const dbState = vi.hoisted(() => ({ sets: [] as SetOp[], commits: 0 }));

// Spread real firestore-utils so cleanForFirestore executes identically to production.
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => {
  const ref = (path: string): Record<string, unknown> => ({
    path,
    collection: (c: string) => ({ doc: (d?: string) => ref(`${path}/${c}/${d ?? 'auto'}`) }),
  });
  return {
    ...(await importOriginal<typeof import('../../../utils/firestore-utils.js')>()),
    getFirestoreDb: () => ({
      collection: (c: string) => ({ doc: (d?: string) => ref(`${c}/${d ?? 'auto'}`) }),
      batch: () => {
        const staged: SetOp[] = [];
        return {
          set: (r: { path: string }, data: Record<string, unknown>, options?: unknown) =>
            staged.push({ path: r.path, data, options }),
          update: vi.fn(),
          delete: vi.fn(),
          commit: async () => {
            dbState.commits += 1;
            dbState.sets.push(...staged);
          },
        };
      },
    }),
  };
});

vi.mock('../../firestore-vector-store/index.js', () => ({
  getFirestoreVectorStore: () => ({
    initialize: async () => undefined,
    addDocuments: async () => undefined,
  }),
}));

vi.mock('../fact-embeddings.js', () => ({
  withFactEmbeddings: async (facts: Record<string, unknown>[]) => facts,
}));

vi.mock('../../writer/facts-dual-write.js', () => ({
  dualWriteFacts: async () => undefined,
  mapDynamicFacts: () => [],
}));

import { warmTemporalParser } from '../../../understanding/temporal/resolve-time.js';
import { forgetCallerTimeZone, rememberCallerTimeZone } from '../../../utils/caller-time-zone.js';
import {
  DeepExtractionWorker,
  type DeepExtractionJob,
  type ExtractedFact,
} from '../deep-extraction-worker.js';
import { buildExtractionFirestoreWritePayloads } from '../extraction-firestore-docs.js';

/** Monday Dec 7 2026, 10:00 in Tokyo (UTC+9, never the server's zone). */
const MONDAY_TOKYO = Date.parse('2026-12-07T01:00:00Z');
const USER_ID = 'riley-test';
const SESSION_ID = 'riley-worker-session';

const extractedFact: ExtractedFact = {
  entityName: 'User',
  factType: 'event',
  key: 'job_interview',
  value: 'Job interview at Larkspur Labs',
  confidence: 0.9,
  temporalContext: 'Thursday',
};

function makeJob(): DeepExtractionJob {
  return {
    jobId: 'job-validity-worker-1',
    userId: USER_ID,
    sessionId: SESSION_ID,
    turnNumber: 3,
    transcript: 'I have a job interview at Larkspur Labs on Thursday.',
    timestamp: new Date(MONDAY_TOKYO),
    priority: 'normal',
    fastCaptureHints: {
      mentionedEntities: [],
      emotionSignals: [],
      topicHints: ['career'],
      dateSignals: [],
      relationshipSignals: [],
    },
  };
}

function makeFakeModel() {
  return {
    generateContent: async (prompt: string) => {
      let body: string;
      if (prompt.includes('Extract entities')) {
        body = JSON.stringify([{ name: 'User', type: 'person', attributes: {}, confidence: 0.9 }]);
      } else if (prompt.includes('Extract facts')) {
        body = JSON.stringify([extractedFact]);
      } else if (prompt.includes('Extract relationships')) {
        body = '[]';
      } else {
        body = JSON.stringify({
          entities: [{ name: 'User', type: 'person', attributes: {}, confidence: 0.9 }],
          facts: [extractedFact],
          relationships: [],
        });
      }
      return { response: Promise.resolve({ text: () => body }) };
    },
  };
}

async function runWorkerJob(): Promise<Record<string, unknown>> {
  dbState.sets.length = 0;
  dbState.commits = 0;
  const worker = new DeepExtractionWorker({ batchTurns: 1 });
  const internals = worker as unknown as {
    getGeminiModel: () => Promise<unknown>;
    processJob: (job: DeepExtractionJob) => Promise<void>;
  };
  internals.getGeminiModel = async () => makeFakeModel();
  await internals.processJob(makeJob());
  expect(dbState.commits).toBe(1);
  const factWrite = dbState.sets.find((s) => s.path.includes('/dynamic_facts/'));
  expect(factWrite).toBeDefined();
  return factWrite!.data;
}

beforeAll(async () => {
  expect(await warmTemporalParser()).toBe(true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetCallerTimeZone(SESSION_ID, USER_ID);
});

describe('DeepExtractionWorker carries extractionValidity into the persisted payload (#4687 A3)', () => {
  it('flag ON with caller zone: written dynamic_facts doc carries validAt and invalidAt', async () => {
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    rememberCallerTimeZone('Asia/Tokyo', SESSION_ID);

    const written = await runWorkerJob();

    expect(written).toMatchObject({
      entityName: 'User',
      factType: 'event',
      key: 'job_interview',
      value: 'Job interview at Larkspur Labs',
      temporalContext: 'Thursday',
      validAt: '2026-12-09T15:00:00.000Z',
      invalidAt: '2026-12-10T15:00:00.000Z',
    });
  });

  it.each(['off', ''] as const)(
    'flag %j: written dynamic_facts doc is strictly identical to today with no validity keys',
    async (flagValue) => {
      vi.stubEnv('MEMORY_VALIDITY', flagValue);
      rememberCallerTimeZone('Asia/Tokyo', SESSION_ID);

      const written = await runWorkerJob();
      const extractedAt = String(written.extractedAt);

      const baseline = buildExtractionFirestoreWritePayloads(
        USER_ID,
        { entities: [], facts: [extractedFact], relationships: [] },
        { sessionId: SESSION_ID, turnNumber: 3 },
        extractedAt,
        { debug: vi.fn() }
      ).facts[0]!;

      // Strict equality: no validAt/invalidAt keys at all, not even with value undefined.
      expect(written).toStrictEqual(baseline);
      expect(Object.keys(written)).not.toContain('validAt');
      expect(Object.keys(written)).not.toContain('invalidAt');
      expect(JSON.stringify(written)).toBe(JSON.stringify(baseline));
    }
  );

  it('flag ON without a known caller zone: written doc has no validity keys', async () => {
    vi.stubEnv('MEMORY_VALIDITY', 'on');

    const written = await runWorkerJob();

    expect(Object.keys(written)).not.toContain('validAt');
    expect(Object.keys(written)).not.toContain('invalidAt');
  });
});

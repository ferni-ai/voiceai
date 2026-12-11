/**
 * Issue #4664 Part 2: nightly MEMORY_VALIDITY job + scheduler route tests.
 *
 * Fictional caller (Riley Test) and invented lines.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  PastTransition,
  ValidityFactRecord,
} from '../../../memory/dynamic/fact-validity-transition.js';
import {
  formatRecall,
  loadRecallSnapshot,
  recallForTurn,
  type RecallStore,
} from '../../../memory/recall/session-recall.js';
import { setBackgroundHoldReader } from '../../../utils/minor-care-background-hold.js';
import { handleScheduledJobsRoutes } from '../index.js';
import { JOB_PATHS } from '../job-paths.js';
import {
  handleMemoryValidity,
  runMemoryValidityJob,
  type MemoryValidityJobDeps,
} from '../memory-validity-job.js';

const RILEY = 'rileyUid000000000000000000a';
const JORDAN = 'jordanUid00000000000000000b';
const FRIDAY = new Date('2026-12-11T03:00:00Z'); // Fri noon JST
const JUNE = new Date('2027-06-01T03:00:00Z');

type StoredDoc = ValidityFactRecord & Record<string, unknown>;

interface MemoryUser {
  timeZone?: string;
  erasing?: boolean;
  exists?: boolean;
  flag?: boolean;
  held?: boolean;
  facts: StoredDoc[];
}

function makeDeps(users: Record<string, MemoryUser>) {
  const reads: string[] = [];
  const writes: Array<{ userId: string; transitions: readonly PastTransition[] }> = [];

  const deps: MemoryValidityJobDeps = {
    listUsers: async () => Object.keys(users),
    flagEnabled: async (uid) => users[uid]?.flag ?? true,
    userProfile: async (uid) => {
      reads.push(`profile:${uid}`);
      const u = users[uid];
      return {
        exists: u?.exists ?? u !== undefined,
        erasing: u?.erasing ?? false,
        timeZone: u?.timeZone,
      };
    },
    facts: async (uid) => {
      reads.push(`facts:${uid}`);
      return (users[uid]?.facts ?? []).map((f) => ({ ...f }));
    },
    markPast: async (uid, transitions) => {
      writes.push({ userId: uid, transitions });
      for (const t of transitions) {
        const doc = users[uid]?.facts.find((f) => f.id === t.id);
        if (doc) {
          doc.validityState = t.validityState;
          doc.pastAt = t.pastAt;
          if (t.pastDateLabel) doc.pastDateLabel = t.pastDateLabel;
        }
      }
    },
    held: async (uid) => users[uid]?.held ?? false,
  };

  return { deps, reads, writes };
}

function makeReq(method: string, url: string, auth?: string): IncomingMessage {
  return {
    method,
    url,
    headers: auth ? { authorization: auth } : {},
  } as unknown as IncomingMessage;
}

function makeRes() {
  const res = { status: 0, body: '' };
  const mock = {
    writeHead: (code: number) => {
      res.status = code;
    },
    end: (chunk?: string) => {
      res.body = chunk ?? '';
    },
  } as unknown as ServerResponse;
  return { res, mock };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  setBackgroundHoldReader(undefined);
});

describe('runMemoryValidityJob', () => {
  it('flag off on server: returns off without touching deps (zero reads, zero writes)', async () => {
    const getDeps = vi.fn();
    const result = await runMemoryValidityJob(getDeps, { env: { MEMORY_VALIDITY: 'off' } });
    expect(result.status).toBe('off');
    expect(result.factsTransitioned).toBe(0);
    expect(getDeps).not.toHaveBeenCalled();
  });

  it('transitions expired events and until-facts (no validAt), skips undated, and is idempotent on rerun', async () => {
    const { deps, writes } = makeDeps({
      [RILEY]: {
        timeZone: 'Asia/Tokyo',
        facts: [
          {
            id: 'f-interview',
            entityName: 'User',
            factType: 'event',
            key: 'job_interview',
            value: 'Job interview at Larkspur Labs',
            validAt: '2026-12-09T15:00:00.000Z',
            invalidAt: '2026-12-10T15:00:00.000Z',
          },
          {
            id: 'f-stay',
            entityName: 'User',
            factType: 'state',
            key: 'living_situation',
            value: 'Staying with her sister on Juniper Street',
            invalidAt: '2027-04-30T15:00:00.000Z', // NO validAt
          },
          {
            id: 'f-undated',
            entityName: 'User',
            factType: 'attribute',
            key: 'city',
            value: 'Lives in Kyoto',
          },
        ],
      },
    });

    const first = await runMemoryValidityJob(async () => deps, {
      env: { MEMORY_VALIDITY: 'on' },
      now: JUNE,
    });
    expect(first.status).toBe('ran');
    expect(first.usersUpdated).toBe(1);
    expect(first.factsTransitioned).toBe(2);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.transitions).toEqual([
      {
        id: 'f-interview',
        validityState: 'past',
        pastAt: '2027-06-01T03:00:00.000Z',
        pastDateLabel: 'Thursday (Dec 10)',
      },
      {
        id: 'f-stay',
        validityState: 'past',
        pastAt: '2027-06-01T03:00:00.000Z',
      },
    ]);

    // Second run is a clean idempotent no-op: zero writes.
    const second = await runMemoryValidityJob(async () => deps, {
      env: { MEMORY_VALIDITY: 'on' },
      now: JUNE,
    });
    expect(second.usersUpdated).toBe(0);
    expect(second.factsTransitioned).toBe(0);
    expect(second.skipped.unchanged).toBe(1);
    expect(writes).toHaveLength(1);
  });

  it('end-to-end with recall: Friday nightly run updates doc so recall asks about Thursday (Dec 10)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const docs: StoredDoc[] = [
      {
        id: 'f-interview',
        entityName: 'User',
        factType: 'event',
        key: 'job_interview',
        value: 'Job interview at Larkspur Labs',
        confidence: 0.9,
        temporalContext: 'Thursday',
        extractedAt: '2026-12-07T01:05:00.000Z',
        validAt: '2026-12-09T15:00:00.000Z',
        invalidAt: '2026-12-10T15:00:00.000Z',
      },
    ];
    const { deps } = makeDeps({ [RILEY]: { timeZone: 'Asia/Tokyo', facts: docs } });

    await runMemoryValidityJob(async () => deps, { env: { MEMORY_VALIDITY: 'on' }, now: FRIDAY });
    expect(docs[0]!.validityState).toBe('past');
    expect(docs[0]!.pastDateLabel).toBe('Thursday (Dec 10)');

    vi.setSystemTime(FRIDAY);
    const store: RecallStore = { facts: async () => docs, summaries: async () => [] };
    const snap = await loadRecallSnapshot(store, RILEY);
    const pastNote = formatRecall(
      recallForTurn(snap, 'how did the interview go?'),
      [],
      'Riley',
      FRIDAY.getTime()
    );
    expect(pastNote).toContain('[already happened] (on Thursday (Dec 10))');

    const presentNote = formatRecall(
      recallForTurn(snap, 'anything I should prep for the interview?'),
      [],
      'Riley',
      FRIDAY.getTime()
    );
    expect(presentNote).toBeNull();
  });

  it('skips MINOR_CARE held, non-member, erasing, flag-off, and honors dryRun + maxUsers', async () => {
    const eventDoc: StoredDoc = {
      id: 'f1',
      factType: 'event',
      validAt: '2026-12-09T15:00:00.000Z',
      invalidAt: '2026-12-10T15:00:00.000Z',
    };
    const { deps, reads, writes } = makeDeps({
      'anon:guest': { timeZone: 'Asia/Tokyo', facts: [{ ...eventDoc }] },
      minorHeldUid0000000000000001: {
        held: true,
        timeZone: 'Asia/Tokyo',
        facts: [{ ...eventDoc }],
      },
      erasingUid000000000000000002: {
        erasing: true,
        timeZone: 'Asia/Tokyo',
        facts: [{ ...eventDoc }],
      },
      flagOffUid000000000000000003: {
        flag: false,
        timeZone: 'Asia/Tokyo',
        facts: [{ ...eventDoc }],
      },
      [RILEY]: { timeZone: 'Asia/Tokyo', facts: [{ ...eventDoc }] },
      [JORDAN]: { timeZone: 'Asia/Tokyo', facts: [{ ...eventDoc }] },
    });

    const dry = await runMemoryValidityJob(async () => deps, {
      env: { MEMORY_VALIDITY: 'on' },
      now: FRIDAY,
      dryRun: true,
      maxUsers: 5,
    });
    expect(writes).toHaveLength(0);
    expect(dry.dryRun).toBe(true);
    expect(dry.usersUpdated).toBe(1);
    expect(dry.factsTransitioned).toBe(1);
    expect(dry.skipped['not-member']).toBe(1);
    expect(dry.skipped['minor-care']).toBe(1);
    expect(dry.skipped.erased).toBe(1);
    expect(dry.skipped['flag-off']).toBe(1);
    expect(dry.skipped.deferred).toBe(1);
    // Held user was skipped BEFORE reading profile or facts.
    expect(reads.some((r) => r.includes('minorHeldUid0000000000000001'))).toBe(false);
  });

  it('fails closed on MINOR_CARE when no background reader is wired', async () => {
    const eventDoc: StoredDoc = {
      id: 'f1',
      factType: 'event',
      validAt: '2026-12-09T15:00:00.000Z',
      invalidAt: '2026-12-10T15:00:00.000Z',
    };
    const { deps, reads, writes } = makeDeps({
      [RILEY]: { timeZone: 'Asia/Tokyo', facts: [eventDoc] },
    });
    delete deps.held;

    const result = await runMemoryValidityJob(async () => deps, {
      env: { MEMORY_VALIDITY: 'on' },
      now: FRIDAY,
    });
    expect(result.skipped['minor-care']).toBe(1);
    expect(writes).toHaveLength(0);
    expect(reads).toEqual([]);
  });

  it('aborts a slow user at perUserTimeoutMs without committing late writes', async () => {
    const markPast = vi.fn();
    const deps: MemoryValidityJobDeps = {
      listUsers: async () => [RILEY],
      flagEnabled: async () => true,
      userProfile: async () => ({ exists: true, erasing: false, timeZone: 'Asia/Tokyo' }),
      facts: () =>
        new Promise(() => {
          // intentionally unsettled so perUserTimeoutMs fires
        }),
      markPast,
      held: async () => false,
    };

    const result = await runMemoryValidityJob(async () => deps, {
      env: { MEMORY_VALIDITY: 'on' },
      now: FRIDAY,
      perUserTimeoutMs: 15,
    });
    expect(result.skipped.timeout).toBe(1);
    expect(markPast).not.toHaveBeenCalled();
  });
});

describe('scheduled-jobs route /api/jobs/memory-validity', () => {
  it('is registered in JOB_PATHS and refuses unauthenticated POST with 401', async () => {
    expect(JOB_PATHS).toContain('/api/jobs/memory-validity');
    const { res, mock } = makeRes();
    const handled = await handleScheduledJobsRoutes(
      makeReq('POST', '/api/jobs/memory-validity'),
      mock,
      '/api/jobs/memory-validity'
    );
    expect(handled).toBe(true);
    expect(res.status).toBe(401);
  });

  it('handleMemoryValidity returns 200 with counts only and zero fact text or full UIDs (off and on)', async () => {
    vi.stubEnv('MEMORY_VALIDITY', 'off');
    const offRes = makeRes();
    await handleMemoryValidity(
      makeReq('POST', '/api/jobs/memory-validity?dryRun=true'),
      offRes.mock
    );
    expect(offRes.res.status).toBe(200);
    const offBody = JSON.parse(offRes.res.body) as Record<string, unknown>;
    expect(offBody.status).toBe('off');
    expect(offBody.dryRun).toBe(true);

    // Flag ON with real user + sentinel fact: HTTP body carries counts & 8-char prefix only.
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const sentinel = 'SENTINEL_HTTP_BODY_9E2B4A';
    const { deps } = makeDeps({
      [RILEY]: {
        timeZone: 'Asia/Tokyo',
        facts: [
          {
            id: 'f-http-sentinel',
            entityName: `Riley ${sentinel}`,
            factType: 'event',
            key: `interview_${sentinel}`,
            value: `Job interview at ${sentinel} Labs`,
            validAt: '2026-12-01T15:00:00.000Z',
            invalidAt: '2026-12-02T15:00:00.000Z',
          },
        ],
      },
    });
    const onRes = makeRes();
    await handleMemoryValidity(
      makeReq('POST', '/api/jobs/memory-validity?dryRun=true'),
      onRes.mock,
      async () => deps
    );
    expect(onRes.res.status).toBe(200);
    const onBody = JSON.parse(onRes.res.body) as {
      status: string;
      dryRun: boolean;
      usersUpdated: number;
      factsTransitioned: number;
      users: Array<{ user: string; outcome: string; transitioned: number }>;
    };
    expect(onBody.status).toBe('ran');
    expect(onBody.dryRun).toBe(true);
    expect(onBody.usersUpdated).toBe(1);
    expect(onBody.factsTransitioned).toBe(1);
    expect(onBody.users).toEqual([
      { user: RILEY.slice(0, 8), outcome: 'updated', reason: 'dry-run', transitioned: 1 },
    ]);
    expect(onRes.res.body).not.toContain(sentinel);
    expect(onRes.res.body).not.toContain(RILEY);
  });
});

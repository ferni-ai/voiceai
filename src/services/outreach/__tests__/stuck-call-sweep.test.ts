/**
 * STUCK_CALL_SWEEP: scheduled_calls rows left 'in_progress' (Twilio's status callback never
 * came) are settled as 'failed' with an "unconfirmed" outcome once their window passes, by
 * the per-minute execute-scheduled-outreach job. Flag off: no query, no write, no key.
 *
 * The real sweep and the real job handler over the in-memory Firestore; the job's other
 * runs (scheduled outreach, deferred calls) are stubbed. Ids and numbers are fictional.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore, type Row } from '../../scheduling/__tests__/fake-firestore.js';

let rows: Row[] = [];
let groupQueries = 0;
/** Runs inside each transaction before the sweep's own read: a callback landing first. */
let beforeTx: (() => void) | undefined;
const db = () => {
  const base = fakeFirestore(rows);
  // Query results whose refs can also update(), as the status callback calls. The shared fake
  // sorts ascending only; here orderBy(f, 'desc') reverses it, and the limit applies after.
  type Q = ReturnType<typeof base.collectionGroup>;
  const withUpdate = (q: Q, desc = false, n = Infinity): unknown => ({
    where: (f: string, op: string, v: unknown) => withUpdate(q.where(f, op, v), desc, n),
    orderBy: (f: string, dir?: 'asc' | 'desc') => withUpdate(q.orderBy(f), dir === 'desc', n),
    limit: (k: number) => withUpdate(q, desc, k),
    get: async () => {
      const snap = await q.get();
      const ordered = desc ? [...snap.docs].reverse() : snap.docs;
      const docs = ordered.slice(0, n).map((d) => ({
        ...d,
        ref: { ...d.ref, update: async (p: object) => void Object.assign(d.ref._row.data, p) },
      }));
      return { ...snap, docs, size: docs.length, empty: docs.length === 0 };
    },
  });
  return {
    ...base,
    collectionGroup: (c: string) => {
      groupQueries++;
      return withUpdate(base.collectionGroup(c));
    },
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      beforeTx?.();
      return base.runTransaction(fn);
    },
  };
};
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/firestore-utils.js')>()),
  getFirestoreDb: () => db(),
}));
// The Twilio status callback (conversational-calls.ts) reads Firestore through this module.
vi.mock('../../superhuman/firestore-utils.js', () => ({ getFirestoreDb: () => db() }));
vi.mock('../deferred-calls.js', () => ({
  executeDueDeferredCalls: async () => ({ due: 0, placed: 0, failed: 0, missed: 0 }),
}));
vi.mock('../scheduled-outreach-executor.js', () => ({
  executeDueScheduledOutreach: async () => ({ due: 0, sent: 0 }),
}));

const { sweepStuckCalls } = await import('../stuck-call-sweep.js');
const { handleCallStatusUpdate } = await import('../conversational-calls.js');
const { handleExecuteScheduledOutreach } =
  await import('../../../api/scheduled-jobs/background-delivery-jobs.js');

const NOW = new Date('2026-12-10T18:00:00.000Z');
const MIN = 60 * 1000;
const ago = (ms: number, from = NOW): string => new Date(from.getTime() - ms).toISOString();

function call(id: string, data: Record<string, unknown>): Row {
  const row = {
    id,
    userId: 'uid-sweep-01',
    collection: 'scheduled_calls',
    data: { id, phoneNumber: '+15555550142', status: 'in_progress', ...data },
  };
  rows.push(row);
  return row;
}

beforeEach(() => {
  rows = [];
  groupQueries = 0;
  beforeTx = undefined;
  vi.stubEnv('STUCK_CALL_SWEEP', 'on');
});
afterEach(() => vi.unstubAllEnvs());

describe('stuck in_progress calls are settled', () => {
  it('a call Twilio took, an hour after its last update: failed, outcome unconfirmed', async () => {
    const row = call('c1', { twilioSid: 'CA_1', updatedAt: ago(60 * MIN) });
    expect(await sweepStuckCalls(NOW)).toEqual({ settled: 1, left: 0 });
    expect(row.data).toMatchObject({
      status: 'failed',
      outcome: 'unconfirmed',
      completedAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
  });

  it('a call Twilio took, 59 minutes after: still in_progress', async () => {
    const row = call('c1', { twilioSid: 'CA_1', updatedAt: ago(59 * MIN) });
    expect(await sweepStuckCalls(NOW)).toEqual({ settled: 0, left: 0 });
    expect(row.data.status).toBe('in_progress');
  });

  it('a dial Twilio never confirmed: left at two hours, settled at three as dial_unconfirmed', async () => {
    const row = call('c1', { updatedAt: ago(120 * MIN) });
    expect(await sweepStuckCalls(NOW)).toEqual({ settled: 0, left: 1 });
    expect(row.data.status).toBe('in_progress');
    expect(await sweepStuckCalls(new Date(NOW.getTime() + 60 * MIN))).toEqual({
      settled: 1,
      left: 0,
    });
    expect(row.data).toMatchObject({ status: 'failed', outcome: 'dial_unconfirmed' });
  });

  it('only in_progress rows: pending, deferred and completed ones are never touched', async () => {
    const old = ago(10 * 60 * MIN);
    const others = ['pending', 'deferred', 'completed'].map((status, i) =>
      call(`c${i}`, { status, twilioSid: 'CA_1', updatedAt: old })
    );
    expect(await sweepStuckCalls(NOW)).toEqual({ settled: 0, left: 0 });
    expect(others.map((r) => [r.data.status, r.data.outcome])).toEqual([
      ['pending', undefined],
      ['deferred', undefined],
      ['completed', undefined],
    ]);
  });

  it('a callback that lands first wins: its outcome stays', async () => {
    const row = call('c1', { twilioSid: 'CA_1', updatedAt: ago(90 * MIN) });
    beforeTx = () => Object.assign(row.data, { status: 'completed', outcome: 'answered' });
    expect(await sweepStuckCalls(NOW)).toEqual({ settled: 0, left: 1 });
    expect(row.data).toMatchObject({ status: 'completed', outcome: 'answered' });
  });

  it('oldest first, 100 a run: the 101st is settled by the next run', async () => {
    for (let i = 0; i < 101; i++)
      call(`c${i}`, { twilioSid: `CA_${i}`, updatedAt: ago((200 - i) * MIN) });
    expect(await sweepStuckCalls(NOW)).toEqual({ settled: 100, left: 0 });
    expect(rows.filter((r) => r.data.status === 'in_progress').map((r) => r.id)).toEqual(['c100']);
    expect(await sweepStuckCalls(NOW)).toEqual({ settled: 1, left: 0 });
  });

  it('oldest first even when the newest were written first: the newest stuck row waits', async () => {
    // c0 is the newest (100 minutes), c100 the oldest (200): write order is newest first.
    for (let i = 0; i < 101; i++)
      call(`c${i}`, { twilioSid: `CA_${i}`, updatedAt: ago((100 + i) * MIN) });
    expect(await sweepStuckCalls(NOW)).toEqual({ settled: 100, left: 0 });
    expect(rows.filter((r) => r.data.status === 'in_progress').map((r) => r.id)).toEqual(['c0']);
  });

  it('a callback that comes after the sweep still lands: completed replaces the settled row', async () => {
    const row = call('c1', { twilioSid: 'CA_1', updatedAt: ago(70 * MIN) });
    await sweepStuckCalls(NOW);
    expect(row.data).toMatchObject({ status: 'failed', outcome: 'unconfirmed' });
    await handleCallStatusUpdate({ CallSid: 'CA_1', CallStatus: 'completed', AnsweredBy: 'human' });
    expect(row.data).toMatchObject({ status: 'completed', outcome: 'answered' });
  });

  it('a settled call is never redialled: nothing is written outside its own row', async () => {
    call('c1', { twilioSid: 'CA_1', updatedAt: ago(2 * 60 * MIN) });
    await sweepStuckCalls(NOW);
    expect(rows.map((r) => `${r.collection}/${r.id}`)).toEqual(['scheduled_calls/c1']);
  });
});

describe('the per-minute execute-scheduled-outreach job', () => {
  const req = {
    url: '/api/jobs/execute-scheduled-outreach',
    headers: {},
  } as unknown as IncomingMessage;
  async function runJob(): Promise<Record<string, unknown>> {
    const end = vi.fn();
    const res = { writeHead: vi.fn(), end } as unknown as ServerResponse;
    await handleExecuteScheduledOutreach(req, res);
    return JSON.parse(end.mock.calls[0][0] as string) as Record<string, unknown>;
  }

  it('flag on: the stuck row is settled and the response says so', async () => {
    const row = call('c1', { twilioSid: 'CA_1', updatedAt: ago(2 * 60 * MIN, new Date()) });
    const body = await runJob();
    expect(body.stuckCalls).toEqual({ settled: 1, left: 0 });
    expect(row.data.status).toBe('failed');
  });

  it('flag off: no query, no write, and the response has no stuckCalls key', async () => {
    vi.stubEnv('STUCK_CALL_SWEEP', '');
    const row = call('c1', { twilioSid: 'CA_1', updatedAt: ago(2 * 60 * MIN, new Date()) });
    const body = await runJob();
    expect(body).not.toHaveProperty('stuckCalls');
    expect(body).toMatchObject({ success: true, deferredCalls: { due: 0 } });
    expect(groupQueries).toBe(0);
    expect(row.data.status).toBe('in_progress');
  });

  it('a sweep that throws is reported, and the outreach result still comes back', async () => {
    call('c1', { twilioSid: 'CA_1', updatedAt: ago(2 * 60 * MIN, new Date()) });
    beforeTx = () => {
      throw new Error('ABORTED');
    };
    const body = await runJob();
    expect(body).toMatchObject({ success: true, due: 0, stuckCalls: { error: 'Error: ABORTED' } });
  });
});

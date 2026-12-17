/**
 * GET /api/superhuman/metrics shows commitments only through commitment-store's filters: none
 * about a topic the caller asked Ferni to forget, none at all when that list can't be read, and
 * with COMMITMENT_SINGLE_WRITER only judged rows. Real route, store and filters; Firestore and
 * the forget list are fakes. Names are fictional.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  forgotten: [] as string[] | null,
  failCommitments: false,
}));

/** One collection's docs, honouring where('status', '==', x) as Firestore does. */
function collectionQuery(base: string, status?: string): Record<string, unknown> {
  const q: Record<string, unknown> = {
    where: (_field: string, _op: string, value: string) => collectionQuery(base, value),
    orderBy: () => q,
    limit: () => q,
    get: async () => {
      if (h.failCommitments && base.endsWith('/commitments')) throw new Error('store down');
      const docs = [...h.docs.entries()]
        .filter(([p, d]) => p.startsWith(`${base}/`) && (!status || d.status === status))
        .map(([p, d]) => ({ id: p.split('/').pop() ?? '', data: () => d }));
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  };
  return q;
}
const db = vi.hoisted(() => ({
  collection: (c: string) => ({
    doc: (uid: string) => ({
      collection: (sub: string) => collectionQuery(`${c}/${uid}/${sub}`),
    }),
  }),
}));

vi.mock('../../utils/firestore-utils.js', async (orig) => ({
  ...(await orig<typeof import('../../utils/firestore-utils.js')>()),
  getFirestoreDb: () => db,
}));
vi.mock('../../services/superhuman/firestore-utils.js', async (orig) => ({
  ...(await orig<typeof import('../../services/superhuman/firestore-utils.js')>()),
  getFirestoreDb: () => db,
}));
vi.mock('../../memory/recall/forget.js', async (orig) => ({
  ...(await orig<typeof import('../../memory/recall/forget.js')>()),
  forgottenTopicsOrNull: async () => h.forgotten,
}));
vi.mock('../verified-subject.js', () => ({
  requireVerifiedSubject: async (req: IncomingMessage) =>
    (req.headers['x-firebase-uid'] as string | undefined) ?? null,
}));

const { handleSuperhumanMetricsRoutes } = await import('../superhuman-metrics-routes.js');
const { commitmentCache } = await import('../../services/superhuman/commitment-store.js');

const UID = 'u-metrics';
const JUDGED = 'after-call-llm';

interface Commitments {
  total: number;
  completed: number;
  pending: number;
  upcoming: string[];
}

async function metricsCommitments(): Promise<Commitments> {
  const out = { status: 0, body: '' };
  const res = {
    writeHead: (status: number) => {
      out.status = status;
      return res;
    },
    end: (chunk?: string) => {
      out.body += chunk ?? '';
      return res;
    },
  };
  const url = '/api/superhuman/metrics';
  const req = {
    method: 'GET',
    url,
    headers: { 'x-firebase-uid': UID },
  } as unknown as IncomingMessage;
  await handleSuperhumanMetricsRoutes(
    req,
    res as unknown as ServerResponse,
    url,
    new URL(`http://x${url}`)
  );
  expect(out.status).toBe(200);
  return (JSON.parse(out.body) as { commitments: Commitments }).commitments;
}

const commitment = (id: string, data: Record<string, unknown>) => {
  h.docs.set(`bogle_users/${UID}/commitments/${id}`, data);
};

describe('superhuman metrics: commitments', () => {
  const flagBefore = process.env.COMMITMENT_SINGLE_WRITER;

  beforeEach(() => {
    h.docs.clear();
    h.forgotten = [];
    h.failCommitments = false;
    delete process.env.COMMITMENT_SINGLE_WRITER;
    commitmentCache.delete(UID);
    // newest first, as the store's orderBy('createdAt', 'desc') reads them
    commitment('c-plants', { summary: 'Water the plants', status: 'active', createdAt: 5 });
    commitment('c-dentist', { summary: 'Call the dentist', status: 'active', source: JUDGED, createdAt: 4 }); // prettier-ignore
    commitment('c-toast', { summary: 'Send Maya the wedding toast', person: 'Maya', status: 'active', source: JUDGED, createdAt: 3 }); // prettier-ignore
    commitment('c-vet', { summary: 'Book the vet', status: 'completed', source: JUDGED, createdAt: 2 }); // prettier-ignore
    commitment('c-loan', { summary: 'Pay Maya back', status: 'completed', source: JUDGED, createdAt: 1 }); // prettier-ignore
  });

  afterEach(() => {
    if (flagBefore === undefined) delete process.env.COMMITMENT_SINGLE_WRITER;
    else process.env.COMMITMENT_SINGLE_WRITER = flagBefore;
  });

  it('R1: a commitment about a forgotten topic is not in upcoming or in any count', async () => {
    h.forgotten = ['Maya'];
    expect(await metricsCommitments()).toEqual({
      total: 3,
      completed: 1,
      pending: 2,
      upcoming: ['Water the plants', 'Call the dentist'],
    });
  });

  it('R1b: when the forget list cannot be read, no commitment is shown', async () => {
    h.forgotten = null;
    expect(await metricsCommitments()).toEqual({
      total: 0,
      completed: 0,
      pending: 0,
      upcoming: [],
    });
  });

  it('R2: with COMMITMENT_SINGLE_WRITER on, a row the judge never wrote is not shown', async () => {
    process.env.COMMITMENT_SINGLE_WRITER = 'on';
    expect(await metricsCommitments()).toEqual({
      total: 4,
      completed: 2,
      pending: 2,
      upcoming: ['Call the dentist', 'Send Maya the wedding toast'],
    });
  });

  it('nothing forgotten, flag off: every active and completed commitment', async () => {
    expect(await metricsCommitments()).toEqual({
      total: 5,
      completed: 2,
      pending: 3,
      upcoming: ['Water the plants', 'Call the dentist', 'Send Maya the wedding toast'],
    });
  });

  it('a store that cannot be read answers the empty shape, never raw docs', async () => {
    h.failCommitments = true;
    expect(await metricsCommitments()).toEqual({
      total: 0,
      completed: 0,
      pending: 0,
      upcoming: [],
    });
  });
});

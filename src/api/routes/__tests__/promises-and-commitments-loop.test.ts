import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FollowUp } from '../../../services/follow-through/index.js';

const state = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  followUps: new Map<string, FollowUp>(),
  commitmentReads: 0,
}));

const makeDocRef = (path: string) => ({
  path,
  get: async () => ({
    exists: state.docs.has(path),
    get: (f: string) => state.docs.get(path)?.[f],
    data: () => state.docs.get(path),
  }),
  update: async (patch: Record<string, unknown>) => {
    state.docs.set(path, { ...(state.docs.get(path) ?? {}), ...patch });
  },
});

const fakeDb = vi.hoisted(() => ({
  collection: (c: string) => ({
    doc: (uid: string) => ({
      collection: (sub: string) => {
        const base = `${c}/${uid}/${sub}`;
        const query = {
          where: () => query,
          orderBy: () => query,
          limit: () => query,
          get: async () => {
            if (c === 'bogle_users' && sub === 'commitments') state.commitmentReads += 1;
            const docs = [...state.docs.entries()]
              .filter(([p]) => p.startsWith(`${base}/`))
              .map(([p, d]) => ({ id: p.split('/').pop()!, data: () => d }));
            return { docs, empty: docs.length === 0, size: docs.length };
          },
        };
        return { ...query, doc: (id: string) => makeDocRef(`${base}/${id}`) };
      },
    }),
  }),
  runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
    fn({
      get: (ref: { get: () => Promise<unknown> }) => ref.get(),
      update: (ref: { path: string }, patch: Record<string, unknown>) => {
        state.docs.set(ref.path, { ...(state.docs.get(ref.path) ?? {}), ...patch });
      },
    }),
}));

vi.mock('../../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => fakeDb,
}));
vi.mock('../../../services/superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => fakeDb,
  recordDegradation: () => undefined,
}));

const followUpStore = vi.hoisted(() => ({
  open: async () => {
    throw new Error('unused');
  },
  live: async (userId: string) =>
    [...state.followUps.values()].filter(
      (f) => f.userId === userId && (f.status === 'open' || f.status === 'surfaced')
    ),
  due: async () => [],
  changedBetween: async () => [],
  save: async (next: FollowUp, expectedUpdatedAt: string) => {
    const current = state.followUps.get(next.id);
    if (!current || current.updatedAt !== expectedUpdatedAt) return false;
    state.followUps.set(next.id, next);
    return true;
  },
}));

vi.mock('../../../services/stores/follow-through-store.js', () => ({
  firestoreFollowUpStore: () => followUpStore,
}));

vi.mock('../../../services/superhuman/commitment-keeper.js', () => ({
  loadUserCommitments: async (uid: string) =>
    [...state.docs.entries()]
      .filter(([p]) => p.startsWith(`bogle_users/${uid}/commitments/`))
      .map(([p, d]) => ({ ...d, id: p.split('/').pop()! })),
  updateCommitmentStatus: async (uid: string, id: string, status: string) => {
    const path = `bogle_users/${uid}/commitments/${id}`;
    state.docs.set(path, { ...(state.docs.get(path) ?? {}), status });
    return true;
  },
}));

vi.mock('../../verified-subject.js', () => ({
  requireVerifiedSubject: async (req: IncomingMessage) =>
    (req.headers['x-firebase-uid'] as string | undefined) ?? null,
}));

import { handlePromisesRoutes } from '../promises.js';
import { handleCommitmentsRoutes } from '../commitments.js';
import { handleSuperhumanMetricsRoutes } from '../../superhuman-metrics-routes.js';
import { commitmentCache } from '../../../services/superhuman/commitment-store.js';

function makeReq(method: string, url: string, uid: string, body?: unknown): IncomingMessage {
  const payload = body !== undefined ? [Buffer.from(JSON.stringify(body))] : [];
  const req = Readable.from(payload) as unknown as IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = { 'x-firebase-uid': uid };
  return req;
}

function makeRes() {
  return {
    statusCode: 200,
    body: '',
    writeHead(status: number) {
      this.statusCode = status;
      return this;
    },
    end(chunk?: string) {
      if (chunk) this.body += chunk;
      return this;
    },
  };
}

describe('Promises & Commitments closed loops + Superhuman Metrics collection fix', () => {
  const uid = 'u-loop';

  beforeEach(() => {
    process.env.PROMISES_PANEL = 'on';
    state.docs.clear();
    state.followUps.clear();
    state.commitmentReads = 0;
    commitmentCache.delete(uid);

    state.docs.set(`bogle_users/${uid}/commitments/c-1`, {
      summary: 'Call the dentist',
      status: 'active',
      createdAt: 100,
    });
    state.followUps.set('p-1', {
      id: 'p-1',
      userId: uid,
      kind: 'commitment',
      text: 'Call the dentist',
      dueAt: '2026-12-20T15:00:00.000Z',
      zone: 'America/New_York',
      repeat: null,
      source: { store: 'commitments', ref: 'c-1' },
      status: 'open',
      surfaced: [],
      createdAt: '2026-12-15T10:00:00.000Z',
      updatedAt: '2026-12-15T10:00:00.000Z',
    });
  });

  it('POST /api/promises/:id/complete closes follow_through and linked commitment', async () => {
    const req = makeReq('POST', '/api/promises/p-1/complete', uid);
    const res = makeRes();
    const handled = await handlePromisesRoutes(
      req,
      res as unknown as ServerResponse,
      '/api/promises/p-1/complete',
      new URL('http://local/api/promises/p-1/complete'),
      () => followUpStore
    );

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(state.followUps.get('p-1')?.status).toBe('done');
    expect(state.docs.get(`bogle_users/${uid}/commitments/c-1`)?.status).toBe('completed');
  });

  it('POST /api/promises/:id/dismiss releases follow_through and dismisses linked commitment', async () => {
    const req = makeReq('POST', '/api/promises/p-1/dismiss', uid);
    const res = makeRes();
    await handlePromisesRoutes(
      req,
      res as unknown as ServerResponse,
      '/api/promises/p-1/dismiss',
      new URL('http://local/api/promises/p-1/dismiss'),
      () => followUpStore
    );

    expect(res.statusCode).toBe(200);
    expect(state.followUps.get('p-1')?.status).toBe('released');
    expect(state.docs.get(`bogle_users/${uid}/commitments/c-1`)?.status).toBe('dismissed');
  });

  it('PATCH /api/promises/:id supports future snoozeUntil and rejects past or non-string snoozeUntil with 400', async () => {
    const snoozeUntil = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const req = makeReq('PATCH', '/api/promises/p-1', uid, { status: 'snoozed', snoozeUntil });
    const res = makeRes();
    await handlePromisesRoutes(
      req,
      res as unknown as ServerResponse,
      '/api/promises/p-1',
      new URL('http://local/api/promises/p-1'),
      () => followUpStore
    );

    expect(res.statusCode).toBe(200);
    expect(state.followUps.get('p-1')?.status).toBe('open');
    expect(state.followUps.get('p-1')?.dueAt).toBe(snoozeUntil);
    expect(state.followUps.get('p-1')?.snoozedUntil).toBe(snoozeUntil);

    // Past snoozeUntil must be rejected with 400
    const pastRes = makeRes();
    await handlePromisesRoutes(
      makeReq('PATCH', '/api/promises/p-1', uid, {
        status: 'snoozed',
        snoozeUntil: '2020-01-01T00:00:00.000Z',
      }),
      pastRes as unknown as ServerResponse,
      '/api/promises/p-1',
      new URL('http://local/api/promises/p-1'),
      () => followUpStore
    );
    expect(pastRes.statusCode).toBe(400);

    // Non-string snoozeUntil (null / number) must be rejected with 400
    for (const bad of [null, 12345]) {
      const badRes = makeRes();
      await handlePromisesRoutes(
        makeReq('PATCH', '/api/promises/p-1', uid, { status: 'snoozed', snoozeUntil: bad }),
        badRes as unknown as ServerResponse,
        '/api/promises/p-1',
        new URL('http://local/api/promises/p-1'),
        () => followUpStore
      );
      expect(badRes.statusCode).toBe(400);
    }
  });

  it('PATCH /api/commitments/:id closes the linked follow-through follow-up', async () => {
    const req = makeReq('PATCH', '/api/commitments/c-1', uid, { status: 'completed' });
    const res = makeRes();
    await handleCommitmentsRoutes(
      req,
      res as unknown as ServerResponse,
      '/api/commitments/c-1',
      new URL('http://local/api/commitments/c-1')
    );

    expect(res.statusCode).toBe(200);
    expect(state.docs.get(`bogle_users/${uid}/commitments/c-1`)?.status).toBe('completed');
    expect(state.followUps.get('p-1')?.status).toBe('done');
  });

  it('GET /api/commitments?fresh=1 bypasses the 15s process cache', async () => {
    const res1 = makeRes();
    await handleCommitmentsRoutes(
      makeReq('GET', '/api/commitments', uid),
      res1 as unknown as ServerResponse,
      '/api/commitments',
      new URL('http://local/api/commitments')
    );
    expect(state.commitmentReads).toBe(1);

    // Cached read does not hit Firestore again
    const res2 = makeRes();
    await handleCommitmentsRoutes(
      makeReq('GET', '/api/commitments', uid),
      res2 as unknown as ServerResponse,
      '/api/commitments',
      new URL('http://local/api/commitments')
    );
    expect(state.commitmentReads).toBe(1);

    // ?fresh=1 bypasses cache and reads live Firestore
    const res3 = makeRes();
    await handleCommitmentsRoutes(
      makeReq('GET', '/api/commitments?fresh=1', uid),
      res3 as unknown as ServerResponse,
      '/api/commitments',
      new URL('http://local/api/commitments?fresh=1')
    );
    expect(state.commitmentReads).toBe(2);
  });

  it('GET /api/superhuman/metrics reads from bogle_users/{uid}, not users/{uid}', async () => {
    state.docs.set(`bogle_users/${uid}/wellbeing/w1`, { energyLevel: 85, timestamp: 2 });
    state.docs.set(`bogle_users/${uid}/values/v1`, {
      alignmentScore: 92,
      alignedAreas: ['Health'],
      misalignedAreas: [],
    });
    state.docs.set(`bogle_users/${uid}/narrative/n1`, {
      currentChapter: 'Building momentum',
      recentThemes: ['focus'],
      growthAreas: ['sleep'],
    });
    state.docs.set(`bogle_users/${uid}/dreams/d1`, {
      title: 'Run a marathon',
      status: 'active',
      progress: 60,
    });

    const res = makeRes();
    const handled = await handleSuperhumanMetricsRoutes(
      makeReq('GET', '/api/superhuman/metrics', uid),
      res as unknown as ServerResponse,
      '/api/superhuman/metrics',
      new URL('http://local/api/superhuman/metrics')
    );

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as {
      commitments: { pending: number; upcoming: string[] };
      capacity: { score: number };
      values: { alignmentScore: number };
      narrative: { currentChapter: string };
      dreams: { active: string[]; progress: number };
    };
    expect(body.commitments.pending).toBe(1);
    expect(body.commitments.upcoming).toEqual(['Call the dentist']);
    expect(body.capacity.score).toBe(85);
    expect(body.values.alignmentScore).toBe(92);
    expect(body.narrative.currentChapter).toBe('Building momentum');
    expect(body.dreams).toEqual({ active: ['Run a marathon'], progress: 60 });
  });
});

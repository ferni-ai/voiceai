import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../auth-middleware.js';

type Data = Record<string, unknown>;

const state = vi.hoisted(() => ({
  docs: new Map<string, Data>(),
  auth: null as AuthContext | null,
  dbAvailable: true,
}));

const makeDocRef = (path: string) => ({
  path,
  id: path.split('/').pop()!,
  get: async () => ({
    exists: state.docs.has(path),
    id: path.split('/').pop()!,
    data: () => (state.docs.has(path) ? { ...state.docs.get(path) } : undefined),
  }),
  set: async (d: Data, opts?: { merge?: boolean }) => {
    const prev = opts?.merge ? (state.docs.get(path) ?? {}) : {};
    state.docs.set(path, { ...prev, ...d });
  },
});

const makeCol = (path: string) => {
  const query = {
    limit: () => query,
    get: async () => {
      const depth = path.split('/').length + 1;
      const docs = [...state.docs.entries()]
        .filter(([p]) => p.startsWith(`${path}/`) && p.split('/').length === depth)
        .map(([p, d]) => ({ id: p.split('/').pop()!, data: () => ({ ...d }) }));
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  };
  return {
    ...query,
    doc: (id: string) => ({
      ...makeDocRef(`${path}/${id}`),
      collection: (sub: string) => makeCol(`${path}/${id}/${sub}`),
    }),
  };
};

const fakeDb = {
  collection: (name: string) => makeCol(name),
  batch: () => {
    const ops: Array<() => Promise<void>> = [];
    return {
      set: (ref: ReturnType<typeof makeDocRef>, d: Data, opts?: { merge?: boolean }) => {
        ops.push(() => ref.set(d, opts));
      },
      commit: async () => {
        for (const op of ops) await op();
      },
    };
  },
};

vi.mock('../../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => (state.dbAvailable ? fakeDb : null),
  cleanForFirestore: (d: Data) =>
    Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)),
}));

vi.mock('../../auth-middleware.js', () => ({
  requireAuth: async (_req: IncomingMessage, res: ServerResponse) => {
    if (!state.auth) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return null;
    }
    return state.auth;
  },
}));

import { handleMilestonesRoutes } from '../milestones.js';

function makeReq(method: string, url: string, body?: unknown): IncomingMessage {
  const payload = body !== undefined ? [Buffer.from(JSON.stringify(body))] : [];
  const req = Readable.from(payload) as unknown as IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = {};
  return req;
}

function makeRes() {
  return {
    statusCode: 200,
    headersSent: false,
    body: '',
    writeHead(status: number) {
      this.statusCode = status;
      this.headersSent = true;
      return this;
    },
    end(chunk?: string) {
      if (chunk) this.body += chunk;
      this.headersSent = true;
      return this;
    },
  };
}

describe('Milestones API (/api/milestones)', () => {
  const uid = 'u-mile-1';

  beforeEach(() => {
    state.docs.clear();
    state.dbAvailable = true;
    state.auth = {
      userId: uid,
      firebaseUid: uid,
      isAdmin: false,
      isDevMode: false,
      authMethod: 'firebase',
    };
  });

  it('validates milestone IDs strictly against traversal, reserved names, and charset', async () => {
    for (const good of ['first-hello', 'streak_30', 'a'.repeat(80)]) {
      const res = makeRes();
      await handleMilestonesRoutes(
        makeReq('POST', '/api/milestones', { id: good, celebrated: true }),
        res as unknown as ServerResponse,
        '/api/milestones'
      );
      expect(res.statusCode).toBe(201);
    }

    for (const bad of [
      '',
      '.',
      '..',
      'foo/bar',
      '__reserved__',
      '__name__',
      '__proto__',
      'constructor',
      'prototype',
      'a'.repeat(81),
      'bad id!',
      '../secret',
      null,
      42,
    ]) {
      const res = makeRes();
      await handleMilestonesRoutes(
        makeReq('POST', '/api/milestones', { id: bad, celebrated: true }),
        res as unknown as ServerResponse,
        '/api/milestones'
      );
      expect(res.statusCode).toBe(400);
    }
  });

  it('rejects unauthenticated and non-Firebase callers with 401 across endpoints', async () => {
    state.auth = null;
    for (const [method, path] of [
      ['GET', '/api/milestones'],
      ['POST', '/api/milestones'],
      ['PUT', '/api/milestones/first-hello'],
      ['POST', '/api/milestones/sync'],
    ] as const) {
      const res = makeRes();
      const handled = await handleMilestonesRoutes(
        makeReq(method, path, {}),
        res as unknown as ServerResponse,
        path
      );
      expect(handled).toBe(true);
      expect(res.statusCode).toBe(401);
    }

    state.auth = {
      userId: 'api-user',
      isAdmin: false,
      isDevMode: false,
      authMethod: 'api_key',
    };
    const apiKeyRes = makeRes();
    await handleMilestonesRoutes(
      makeReq('GET', '/api/milestones'),
      apiKeyRes as unknown as ServerResponse,
      '/api/milestones'
    );
    expect(apiKeyRes.statusCode).toBe(401);
  });

  it('supports POST, PUT, and GET with idempotent merge preserving earliest unlockedAt', async () => {
    const postRes = makeRes();
    await handleMilestonesRoutes(
      makeReq('POST', '/api/milestones', {
        id: 'first-hello',
        unlockedAt: '2026-10-10T12:00:00.000Z',
        celebrated: true,
        progress: 1,
        metadata: { personaId: 'ferni', source: 'web' },
      }),
      postRes as unknown as ServerResponse,
      '/api/milestones'
    );
    expect(postRes.statusCode).toBe(201);
    const created = JSON.parse(postRes.body).milestone;
    expect(created).toMatchObject({
      id: 'first-hello',
      unlockedAt: '2026-10-10T12:00:00.000Z',
      celebrated: true,
      progress: 1,
      metadata: { personaId: 'ferni', source: 'web' },
    });

    // PUT with a later unlockedAt and celebrated: false preserves earliest unlockedAt and celebrated: true
    const putRes = makeRes();
    await handleMilestonesRoutes(
      makeReq('PUT', '/api/milestones/first-hello', {
        unlockedAt: '2026-11-01T00:00:00.000Z',
        celebrated: false,
        outreachDone: true,
        progress: 3,
        metadata: { channel: 'voice' },
      }),
      putRes as unknown as ServerResponse,
      '/api/milestones/first-hello'
    );
    expect(putRes.statusCode).toBe(200);
    expect(JSON.parse(putRes.body).milestone).toMatchObject({
      id: 'first-hello',
      unlockedAt: '2026-10-10T12:00:00.000Z',
      celebrated: true,
      outreachDone: true,
      progress: 3,
      metadata: { personaId: 'ferni', source: 'web', channel: 'voice' },
    });

    // GET lists the user's milestones only
    state.docs.set('bogle_users/other-user/milestones/secret', {
      id: 'secret',
      unlockedAt: '2026-09-01T00:00:00.000Z',
      celebrated: true,
    });
    const listRes = makeRes();
    await handleMilestonesRoutes(
      makeReq('GET', '/api/milestones'),
      listRes as unknown as ServerResponse,
      '/api/milestones'
    );
    expect(listRes.statusCode).toBe(200);
    const listed = JSON.parse(listRes.body);
    expect(listed.success).toBe(true);
    expect(listed.count).toBe(1);
    expect(listed.milestones.map((m: { id: string }) => m.id)).toEqual(['first-hello']);
  });

  it('rejects invalid milestone IDs, path mismatches, and malformed metadata with 400', async () => {
    for (const badPath of [
      '/api/milestones/..',
      '/api/milestones/__reserved__',
      '/api/milestones/foo/bar',
      '/api/milestones/foo%2Fbar',
      '/api/milestones/sync',
    ]) {
      const res = makeRes();
      await handleMilestonesRoutes(
        makeReq('PUT', badPath, { celebrated: true }),
        res as unknown as ServerResponse,
        badPath
      );
      expect(res.statusCode).toBe(400);
    }

    const mismatch = makeRes();
    await handleMilestonesRoutes(
      makeReq('PUT', '/api/milestones/first-hello', { id: 'other-id', celebrated: true }),
      mismatch as unknown as ServerResponse,
      '/api/milestones/first-hello'
    );
    expect(mismatch.statusCode).toBe(400);

    const badMeta = makeRes();
    await handleMilestonesRoutes(
      makeReq('POST', '/api/milestones', {
        id: 'week-together',
        metadata: { nested: { bad: true } },
      }),
      badMeta as unknown as ServerResponse,
      '/api/milestones'
    );
    expect(badMeta.statusCode).toBe(400);

    const tooManyKeys: Record<string, string> = {};
    for (let i = 0; i < 11; i++) tooManyKeys[`k${i}`] = 'v';
    const metaLimit = makeRes();
    await handleMilestonesRoutes(
      makeReq('POST', '/api/milestones', {
        id: 'week-together',
        metadata: tooManyKeys,
      }),
      metaLimit as unknown as ServerResponse,
      '/api/milestones'
    );
    expect(metaLimit.statusCode).toBe(400);
  });

  it('merges up to 50 client milestones idempotently via POST /api/milestones/sync and rejects >50', async () => {
    // Seed an existing Firestore milestone with an earlier timestamp
    state.docs.set(`bogle_users/${uid}/milestones/first-hello`, {
      id: 'first-hello',
      unlockedAt: '2026-08-01T10:00:00.000Z',
      celebrated: true,
      updatedAt: '2026-08-01T10:00:00.000Z',
    });

    const syncRes = makeRes();
    await handleMilestonesRoutes(
      makeReq('POST', '/api/milestones/sync', {
        milestones: [
          {
            id: 'first-hello',
            unlockedAt: '2026-10-01T10:00:00.000Z',
            celebrated: false,
            outreachDone: true,
          },
          {
            id: 'week-together',
            celebratedAt: Date.parse('2026-08-08T10:00:00.000Z'),
            celebrated: true,
            progress: 7,
          },
          {
            id: 'week-together',
            unlockedAt: '2026-08-07T10:00:00.000Z',
            celebrated: true,
            progress: 5,
          },
        ],
      }),
      syncRes as unknown as ServerResponse,
      '/api/milestones/sync'
    );
    expect(syncRes.statusCode).toBe(200);
    const body = JSON.parse(syncRes.body);
    expect(body.success).toBe(true);
    expect(body.synced).toBe(2);
    expect(body.count).toBe(2);
    expect(body.milestones).toEqual([
      expect.objectContaining({
        id: 'first-hello',
        unlockedAt: '2026-08-01T10:00:00.000Z',
        celebrated: true,
        outreachDone: true,
      }),
      expect.objectContaining({
        id: 'week-together',
        unlockedAt: '2026-08-07T10:00:00.000Z',
        celebrated: true,
        progress: 7,
      }),
    ]);

    // Reject batches exceeding 50 milestones
    const oversize = Array.from({ length: 51 }, (_, i) => ({
      id: `m-${i}`,
      celebrated: true,
    }));
    const overRes = makeRes();
    await handleMilestonesRoutes(
      makeReq('POST', '/api/milestones/sync', { milestones: oversize }),
      overRes as unknown as ServerResponse,
      '/api/milestones/sync'
    );
    expect(overRes.statusCode).toBe(400);
  });

  it('returns 503 when Firestore is unavailable and false for unrelated routes', async () => {
    state.dbAvailable = false;
    const res = makeRes();
    await handleMilestonesRoutes(
      makeReq('GET', '/api/milestones'),
      res as unknown as ServerResponse,
      '/api/milestones'
    );
    expect(res.statusCode).toBe(503);

    const unrelated = await handleMilestonesRoutes(
      makeReq('DELETE', '/api/milestones/first-hello'),
      makeRes() as unknown as ServerResponse,
      '/api/milestones/first-hello'
    );
    expect(unrelated).toBe(false);
  });
});

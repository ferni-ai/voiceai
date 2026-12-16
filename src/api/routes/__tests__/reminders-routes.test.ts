import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../auth-middleware.js';

type Data = Record<string, unknown>;

const state = vi.hoisted(() => ({
  docs: new Map<string, Data>(),
  auth: null as AuthContext | null,
}));

const makeDocRef = (path: string) => ({
  path,
  id: path.split('/').pop(),
  get: async () => ({
    exists: state.docs.has(path),
    id: path.split('/').pop(),
    data: () => (state.docs.has(path) ? { ...state.docs.get(path) } : undefined),
  }),
  set: async (d: Data) => {
    state.docs.set(path, { ...d });
  },
  update: async (patch: Data) => {
    if (!state.docs.has(path)) throw new Error('NOT_FOUND');
    state.docs.set(path, { ...(state.docs.get(path) ?? {}), ...patch });
  },
  delete: async () => {
    state.docs.delete(path);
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

vi.mock('../../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => ({ collection: (name: string) => makeCol(name) }),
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

import { handleRemindersRoutes } from '../reminders.js';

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

describe('Reminders CRUD API (/api/reminders)', () => {
  const uid = 'u-rem-1';

  beforeEach(() => {
    state.docs.clear();
    state.auth = {
      userId: uid,
      firebaseUid: uid,
      isAdmin: false,
      isDevMode: false,
      authMethod: 'firebase',
    };
  });

  it('rejects unauthenticated and non-Firebase callers with 401', async () => {
    state.auth = null;
    const res1 = makeRes();
    await handleRemindersRoutes(
      makeReq('GET', '/api/reminders'),
      res1 as unknown as ServerResponse,
      '/api/reminders',
      new URL('http://local/api/reminders')
    );
    expect(res1.statusCode).toBe(401);

    state.auth = {
      userId: 'api-user',
      isAdmin: false,
      isDevMode: false,
      authMethod: 'api_key',
    };
    const res2 = makeRes();
    await handleRemindersRoutes(
      makeReq('GET', '/api/reminders'),
      res2 as unknown as ServerResponse,
      '/api/reminders',
      new URL('http://local/api/reminders')
    );
    expect(res2.statusCode).toBe(401);
  });

  it('supports full POST -> GET -> PATCH -> DELETE lifecycle with reminder-scheduler schema', async () => {
    // POST
    const createRes = makeRes();
    const handled = await handleRemindersRoutes(
      makeReq('POST', '/api/reminders', {
        message: 'Take vitamins',
        scheduledFor: '2026-12-20T09:00:00.000Z',
        timezone: 'America/Los_Angeles',
        deliveryMethod: 'in_app',
      }),
      createRes as unknown as ServerResponse,
      '/api/reminders',
      new URL('http://local/api/reminders')
    );
    expect(handled).toBe(true);
    expect(createRes.statusCode).toBe(201);
    const created = JSON.parse(createRes.body) as {
      success: boolean;
      reminder: {
        id: string;
        userId: string;
        message: string;
        status: string;
        attempts: number;
        deliveryMethod: string;
        timezone: string;
      };
    };
    expect(created.reminder).toMatchObject({
      userId: uid,
      message: 'Take vitamins',
      status: 'pending',
      attempts: 0,
      deliveryMethod: 'in_app',
      timezone: 'America/Los_Angeles',
    });
    const reminderId = created.reminder.id;

    // GET
    const listRes = makeRes();
    await handleRemindersRoutes(
      makeReq('GET', '/api/reminders?status=pending'),
      listRes as unknown as ServerResponse,
      '/api/reminders',
      new URL('http://local/api/reminders?status=pending')
    );
    expect(listRes.statusCode).toBe(200);
    const listed = JSON.parse(listRes.body) as { reminders: Array<{ id: string }> };
    expect(listed.reminders.map((r) => r.id)).toEqual([reminderId]);

    // PATCH
    const patchRes = makeRes();
    await handleRemindersRoutes(
      makeReq('PATCH', `/api/reminders/${reminderId}`, {
        message: 'Take vitamins with breakfast',
        status: 'cancelled',
      }),
      patchRes as unknown as ServerResponse,
      `/api/reminders/${reminderId}`,
      new URL(`http://local/api/reminders/${reminderId}`)
    );
    expect(patchRes.statusCode).toBe(200);
    expect(JSON.parse(patchRes.body).reminder).toMatchObject({
      id: reminderId,
      message: 'Take vitamins with breakfast',
      status: 'cancelled',
    });

    // DELETE
    const delRes = makeRes();
    await handleRemindersRoutes(
      makeReq('DELETE', `/api/reminders/${reminderId}`),
      delRes as unknown as ServerResponse,
      `/api/reminders/${reminderId}`,
      new URL(`http://local/api/reminders/${reminderId}`)
    );
    expect(delRes.statusCode).toBe(200);
    expect(state.docs.has(`bogle_users/${uid}/reminders/${reminderId}`)).toBe(false);

    // Deleting again returns 404
    const delAgain = makeRes();
    await handleRemindersRoutes(
      makeReq('DELETE', `/api/reminders/${reminderId}`),
      delAgain as unknown as ServerResponse,
      `/api/reminders/${reminderId}`,
      new URL(`http://local/api/reminders/${reminderId}`)
    );
    expect(delAgain.statusCode).toBe(404);
  });
});

import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Data = Record<string, unknown>;

const fake = vi.hoisted(() => {
  const docs = new Map<string, Data>();
  const ms = (v: unknown) => (v instanceof Date ? v.getTime() : Date.parse(String(v)));
  const docRef = (path: string): unknown => ({
    id: path.split('/').pop(),
    collection: (name: string) => colRef(`${path}/${name}`),
    get: async () => ({
      id: path.split('/').pop(),
      exists: docs.has(path),
      data: () => docs.get(path),
    }),
  });
  const query = (path: string, order?: [string, string], max = Infinity): unknown => ({
    select: () => query(path, order, max),
    orderBy: (field: string, dir = 'asc') => query(path, [field, dir], max),
    limit: (n: number) => query(path, order, n),
    get: async () => {
      const rows = [...docs]
        .filter(([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
        .map(([p, d]) => ({ id: p.split('/').pop()!, data: () => d }));
      if (order) {
        const [field, dir] = order;
        rows.sort(
          (a, b) => (ms(a.data()[field]) - ms(b.data()[field])) * (dir === 'desc' ? -1 : 1)
        );
      }
      return { docs: rows.slice(0, max) };
    },
  });
  const colRef = (path: string): unknown => ({
    ...(query(path) as object),
    doc: (id: string) => docRef(`${path}/${id}`),
  });
  return { docs, db: { collection: (name: string) => colRef(name) } };
});

vi.mock('../../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => fake.db,
}));

vi.mock('../../../services/engagement/engagement-store.js', () => ({
  getEngagementStore: async () => ({
    getConversationSessions: async () => [],
    getConversationSession: async () => null,
  }),
}));

import { getConversationHistoryService } from '../../../services/stores/conversation-history.js';
import { handleConversationsRoutes } from '../conversations.js';

function makeReq(method: string, url: string, uid: string): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = { 'x-firebase-uid': uid };
  return req;
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: '',
    writeHead(status: number, headers?: Record<string, string>) {
      this.statusCode = status;
      if (headers) Object.assign(this.headers, headers);
      return this;
    },
    end(chunk?: string) {
      if (chunk) this.body += chunk;
      return this;
    },
  };
}

describe('Call History enriched summaries & GET /api/conversations/:id', () => {
  const uid = 'u-conv';

  beforeEach(() => {
    fake.docs.clear();
    fake.docs.set(`bogle_users/${uid}/conversations/call_1`, {
      startedAt: '2026-12-10T10:00:00.000Z',
      endedAt: '2026-12-10T10:12:00.000Z',
      personaId: 'ferni',
      turnCount: 6,
      userTurnCount: 3,
      sessionId: 'sess_1',
    });
    fake.docs.set(`bogle_users/${uid}/summaries/sum_1`, {
      sessionId: 'sess_1',
      timestamp: '2026-12-10T10:12:30.000Z',
      summary: 'Planned the weekend hike and talked through work stress',
      mainTopics: ['Hiking', 'Work balance'],
      keyPoints: ['Picked Eagle Creek trail', 'Decided to leave phone on airplane mode'],
      decisionsReached: ['Start trail at 8am Saturday'],
    });
    fake.docs.set(`bogle_users/${uid}/conversations/call_1/turns/t1`, {
      role: 'user',
      content: 'I really need to unplug this weekend.',
      timestamp: '2026-12-10T10:01:00.000Z',
    });
    fake.docs.set(`bogle_users/${uid}/conversations/call_1/turns/t2`, {
      role: 'assistant',
      content: 'Eagle Creek sounds like a great reset.',
      timestamp: '2026-12-10T10:01:20.000Z',
    });
  });

  it('enriches agent calls from bogle_users/{uid}/summaries with real summary, topics, insights, and highlights', async () => {
    const history = await getConversationHistoryService().getHistory(uid);

    expect(history.sessions).toHaveLength(1);
    expect(history.sessions[0]).toMatchObject({
      id: 'call_1',
      summary: 'Planned the weekend hike and talked through work stress',
      topicsDiscussed: ['Hiking', 'Work balance'],
      insights: ['Start trail at 8am Saturday'],
    });
    expect(history.sessions[0].highlights).toEqual(
      expect.arrayContaining([
        'Planned the weekend hike and talked through work stress',
        'Picked Eagle Creek trail',
      ])
    );
  });

  it('GET /api/conversations returns no-store (never max-age cached)', async () => {
    const res = makeRes();
    await handleConversationsRoutes(
      makeReq('GET', '/api/conversations', uid),
      res as unknown as ServerResponse,
      '/api/conversations',
      new URL('http://local/api/conversations')
    );

    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control'] ?? '').not.toMatch(/max-age=[1-9]/);
    const body = JSON.parse(res.body) as { sessions: Array<{ topicsDiscussed: string[] }> };
    expect(body.sessions[0].topicsDiscussed).toEqual(['Hiking', 'Work balance']);
  });

  it('GET /api/conversations/:id returns call detail with bounded turn previews and 404 for another user', async () => {
    const res = makeRes();
    const handled = await handleConversationsRoutes(
      makeReq('GET', '/api/conversations/call_1', uid),
      res as unknown as ServerResponse,
      '/api/conversations/call_1',
      new URL('http://local/api/conversations/call_1')
    );

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    const detail = JSON.parse(res.body) as {
      id: string;
      summary: string;
      topicsDiscussed: string[];
      highlights: string[];
      turns: Array<{ role: string; preview: string }>;
    };
    expect(detail.id).toBe('call_1');
    expect(detail.summary).toBe('Planned the weekend hike and talked through work stress');
    expect(detail.topicsDiscussed).toEqual(['Hiking', 'Work balance']);
    expect(detail.turns).toHaveLength(2);
    expect(detail.turns[0]).toMatchObject({
      role: 'user',
      preview: 'I really need to unplug this weekend.',
    });

    // Different verified caller cannot read u-conv's call
    const otherRes = makeRes();
    await handleConversationsRoutes(
      makeReq('GET', '/api/conversations/call_1', 'other-user'),
      otherRes as unknown as ServerResponse,
      '/api/conversations/call_1',
      new URL('http://local/api/conversations/call_1')
    );
    expect(otherRes.statusCode).toBe(404);
  });

  it('passes GET /api/conversations/threads through (returns false) and returns 404 for reserved IDs', async () => {
    const threadsRes = makeRes();
    const handledThreads = await handleConversationsRoutes(
      makeReq('GET', '/api/conversations/threads', uid),
      threadsRes as unknown as ServerResponse,
      '/api/conversations/threads',
      new URL('http://local/api/conversations/threads')
    );
    expect(handledThreads).toBe(false);

    const reservedRes = makeRes();
    const handledReserved = await handleConversationsRoutes(
      makeReq('GET', '/api/conversations/__reserved__', uid),
      reservedRes as unknown as ServerResponse,
      '/api/conversations/__reserved__',
      new URL('http://local/api/conversations/__reserved__')
    );
    expect(handledReserved).toBe(true);
    expect(reservedRes.statusCode).toBe(404);
  });

  it('strips forgotten summary from GET /api/conversations when FORGET_EVERY_READER=on', async () => {
    const prev = process.env.FORGET_EVERY_READER;
    process.env.FORGET_EVERY_READER = 'on';
    fake.docs.set(`bogle_users/${uid}/memory_state/forgotten`, {
      topics: ['weekend hike'],
      generation: 1,
    });
    try {
      const res = makeRes();
      await handleConversationsRoutes(
        makeReq('GET', '/api/conversations', uid),
        res as unknown as ServerResponse,
        '/api/conversations',
        new URL('http://local/api/conversations')
      );
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as {
        sessions: Array<{ summary?: string; highlights: string[] }>;
      };
      expect(body.sessions[0].summary).toBeUndefined();
      expect(body.sessions[0].highlights.join(' ')).not.toContain('weekend hike');
    } finally {
      if (prev === undefined) delete process.env.FORGET_EVERY_READER;
      else process.env.FORGET_EVERY_READER = prev;
    }
  });
});

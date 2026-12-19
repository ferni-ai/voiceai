/**
 * Memory Lane & /api/memories routing through the real API server (src/servers/api/index.ts).
 *
 * Verifies:
 * 1. All 4 Memory Lane endpoints dispatch to handleMemoriesRoutes (never 404):
 *    - GET /api/memories/on-this-day
 *    - GET /api/memories/highlights
 *    - GET /api/memories/timeline
 *    - PATCH /api/memories/:memoryId/reaction
 * 2. Existing /api/memories/{known,remembered,from-call} endpoints continue to reach
 *    their dedicated handlers without shadowing.
 * 3. The widened direct prefix guard in src/servers/api/index.ts
 *    (`pathname.startsWith('/api/cognitive') || pathname.startsWith('/api/memories')`)
 *    dispatches all 4 Memory Lane endpoints even when falling through past
 *    handleEngagementRoutes, and never shadows non-Memory-Lane /api/memories/* paths.
 */
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  bypassEngagement: false,
  memoriesCalls: [] as Array<{ method: string; pathname: string }>,
  knownCalls: [] as Array<{ method: string; pathname: string }>,
  rememberedCalls: [] as Array<{ method: string; pathname: string }>,
  fromCallCalls: [] as Array<{ method: string; pathname: string }>,
}));

const sampleLearnedAt = vi.hoisted(() => new Date().toISOString());
const sampleMemory = vi.hoisted(() => ({
  id: 'mem-1',
  content: 'Celebrated finishing the marathon',
  title: 'Marathon finish',
  type: 'milestone',
  emotionalTone: 'joy',
  occurredAt: new Date('2025-12-10T12:00:00.000Z'),
  personaId: 'ferni',
  topicTags: ['running'],
  score: 0.92,
  reactions: [],
}));

vi.mock('../api-listen.js', () => ({ listenAndStart: vi.fn() }));
vi.mock('../call-availability.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../call-availability.js')>()),
  decideCallsAtStartup: () => true,
}));
vi.mock('../process-guards.js', () => ({ installProcessGuards: vi.fn() }));

vi.mock('../../../services/identity/firebase-auth.js', () => ({
  verifyFirebaseToken: vi.fn(async (token: string) =>
    token === 'tok-memory-user'
      ? { uid: 'uid-memory-user', claims: { admin: false }, isAnonymous: false }
      : null
  ),
}));

vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

vi.mock('../../../services/memory-lane/index.js', () => ({
  collectAllMemories: vi.fn(async () => undefined),
  getOnThisDayHighlights: vi.fn(async () => ({ memories: [sampleMemory] })),
  getHighlights: vi.fn(async () => ({
    memories: [sampleMemory],
    hasMore: false,
    nextCursor: undefined,
  })),
  loadMemories: vi.fn(async () => [sampleMemory]),
  recordReaction: vi.fn(async () => true),
}));

vi.mock('../../../intelligence/memory-view/known.js', () => ({
  ForgottenTopicsUnreadable: class ForgottenTopicsUnreadable extends Error {},
  isMemoryViewOn: vi.fn(() => true),
  isMemoryViewPonderingOn: vi.fn(() => false),
  loadKnownView: vi.fn(async (userId: string) => ({
    people: [{ id: 'w1', kind: 'world', text: `known for ${userId}`, source: 'told' }],
    lifeNow: [],
    dates: [],
    preferences: [],
    readsYou: [],
  })),
}));

vi.mock('../../../intelligence/memory-view/actions.js', () => ({
  applyKnownAction: vi.fn(async () => ({ kind: 'done' as const })),
}));

vi.mock('../../../api/routes/known-store.js', () => ({
  firestoreKnownStore: { tag: 'mock-known-store' },
}));
vi.mock('../../../api/routes/known-action-store.js', () => ({
  firestoreActionStore: { tag: 'mock-known-action-store' },
}));

vi.mock('../../../memory/recall/memory-control.js', () => ({
  listRemembered: vi.fn(async () => [
    {
      id: 'f1',
      subject: 'you',
      detail: 'dog name: Biscuit',
      learnedAt: sampleLearnedAt,
    },
  ]),
  forgetRemembered: vi.fn(async () => true),
  correctRemembered: vi.fn(async (_u: string, _id: string, value: unknown) => ({
    kind: 'corrected' as const,
    fact: {
      id: 'f1',
      subject: 'you',
      detail: `dog name: ${String(value)}`,
      fromYou: true,
    },
  })),
}));

vi.mock('../../../memory/storage/memory-control-store.js', () => ({
  firestoreMemoryControlStore: { adapter: 'mock-control-store' },
}));

vi.mock('../../../api/routes/memories.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/routes/memories.js')>();
  return {
    ...actual,
    handleMemoriesRoutes: vi.fn(async (req, res, pathname, parsedUrl) => {
      state.memoriesCalls.push({ method: req.method ?? 'GET', pathname });
      return actual.handleMemoriesRoutes(req, res, pathname, parsedUrl);
    }),
  };
});

vi.mock('../../../api/routes/known.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/routes/known.js')>();
  return {
    ...actual,
    handleKnownRoutes: vi.fn(async (req, res, pathname, parsedUrl) => {
      state.knownCalls.push({ method: req.method ?? 'GET', pathname });
      return actual.handleKnownRoutes(req, res, pathname, parsedUrl);
    }),
  };
});

vi.mock('../../../api/routes/remembered.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/routes/remembered.js')>();
  return {
    ...actual,
    handleRememberedRoutes: vi.fn(async (req, res, pathname, parsedUrl) => {
      state.rememberedCalls.push({ method: req.method ?? 'GET', pathname });
      return actual.handleRememberedRoutes(req, res, pathname, parsedUrl);
    }),
  };
});

vi.mock('../../../api/routes/call-remembered.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/routes/call-remembered.js')>();
  return {
    ...actual,
    handleCallRememberedRoute: vi.fn(async (req, res, pathname, parsedUrl, deps) => {
      state.fromCallCalls.push({ method: req.method ?? 'GET', pathname });
      return actual.handleCallRememberedRoute(req, res, pathname, parsedUrl, deps);
    }),
  };
});

vi.mock('../../../api/engagement-routes.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../api/engagement-routes.js')>();
  return {
    ...actual,
    handleEngagementRoutes: vi.fn(async (req, res, pathname, parsedUrl) => {
      if (state.bypassEngagement) return false;
      return actual.handleEngagementRoutes(req, res, pathname, parsedUrl);
    }),
  };
});

type Entry = typeof import('../index.js');
let entry: Entry;
let base = '';
const SIGNALS = ['SIGTERM', 'SIGINT'] as const;
const signalListeners = new Map(SIGNALS.map((s) => [s, new Set(process.listeners(s))]));

const AUTH_HEADERS = { authorization: 'Bearer tok-memory-user' };

beforeAll(async () => {
  vi.stubEnv('MEMORY_VIEW', 'on');
  vi.stubEnv('PORT', '0');
  vi.stubEnv('LIVEKIT_URL', 'wss://memory-lane.example.test');
  entry = await import('../index.js');
  entry.stopDDoSMonitoring();
  await new Promise<void>((resolve) => {
    entry.server.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(entry.server.address() as AddressInfo).port}`;
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  for (const signal of SIGNALS) {
    for (const fn of process.listeners(signal)) {
      if (!signalListeners.get(signal)?.has(fn)) process.off(signal, fn);
    }
  }
  if (entry?.server) {
    await new Promise<void>((resolve) => {
      entry.server.close(() => resolve());
    });
  }
});

beforeEach(() => {
  state.bypassEngagement = false;
  state.memoriesCalls.length = 0;
  state.knownCalls.length = 0;
  state.rememberedCalls.length = 0;
  state.fromCallCalls.length = 0;
});

describe('Memory Lane & /api/memories routing through src/servers/api/index.ts', () => {
  describe('Memory Lane endpoints dispatch to handleMemoriesRoutes', () => {
    it('routes GET /api/memories/on-this-day', async () => {
      const res = await fetch(`${base}/api/memories/on-this-day`, { headers: AUTH_HEADERS });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { memories: Array<{ id: string }>; hasContent: boolean };
      expect(body.hasContent).toBe(true);
      expect(body.memories[0]?.id).toBe('mem-1');
      expect(state.memoriesCalls).toContainEqual({
        method: 'GET',
        pathname: '/api/memories/on-this-day',
      });
    });

    it('routes GET /api/memories/highlights', async () => {
      const res = await fetch(`${base}/api/memories/highlights`, { headers: AUTH_HEADERS });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { memories: Array<{ id: string }>; hasMore: boolean };
      expect(body.hasMore).toBe(false);
      expect(body.memories[0]?.id).toBe('mem-1');
      expect(state.memoriesCalls).toContainEqual({
        method: 'GET',
        pathname: '/api/memories/highlights',
      });
    });

    it('routes GET /api/memories/timeline', async () => {
      const res = await fetch(`${base}/api/memories/timeline`, { headers: AUTH_HEADERS });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { totalMemories: number; groups: unknown[] };
      expect(body.totalMemories).toBe(1);
      expect(body.groups.length).toBeGreaterThan(0);
      expect(state.memoriesCalls).toContainEqual({
        method: 'GET',
        pathname: '/api/memories/timeline',
      });
    });

    it('routes PATCH /api/memories/:memoryId/reaction', async () => {
      const res = await fetch(`${base}/api/memories/mem-1/reaction`, {
        method: 'PATCH',
        headers: { ...AUTH_HEADERS, 'content-type': 'application/json' },
        body: JSON.stringify({ reaction: 'loved' }),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        memoryId: 'mem-1',
        reaction: 'loved',
      });
      expect(state.memoriesCalls).toContainEqual({
        method: 'PATCH',
        pathname: '/api/memories/mem-1/reaction',
      });
    });
  });

  describe('existing /api/memories/{known,remembered,from-call} routes are not shadowed', () => {
    it('routes GET /api/memories/known to handleKnownRoutes', async () => {
      const res = await fetch(`${base}/api/memories/known`, { headers: AUTH_HEADERS });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { people: Array<{ id: string }> };
      expect(body.people[0]?.id).toBe('w1');
      expect(state.knownCalls).toContainEqual({ method: 'GET', pathname: '/api/memories/known' });
    });

    it('routes POST /api/memories/known/:kind/:id to handleKnownRoutes', async () => {
      const res = await fetch(`${base}/api/memories/known/fact/f1`, {
        method: 'POST',
        headers: { ...AUTH_HEADERS, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'forget' }),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true, kind: 'done' });
      expect(state.knownCalls).toContainEqual({
        method: 'POST',
        pathname: '/api/memories/known/fact/f1',
      });
    });

    it('routes GET /api/memories/remembered to handleRememberedRoutes', async () => {
      const res = await fetch(`${base}/api/memories/remembered`, { headers: AUTH_HEADERS });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { facts: Array<{ id: string }> };
      expect(body.facts[0]?.id).toBe('f1');
      expect(state.rememberedCalls).toContainEqual({
        method: 'GET',
        pathname: '/api/memories/remembered',
      });
    });

    it('routes DELETE and PATCH /api/memories/remembered/:id to handleRememberedRoutes', async () => {
      const delRes = await fetch(`${base}/api/memories/remembered/f1`, {
        method: 'DELETE',
        headers: AUTH_HEADERS,
      });
      expect(delRes.status).toBe(200);
      expect(await delRes.json()).toEqual({ success: true, id: 'f1' });

      const patchRes = await fetch(`${base}/api/memories/remembered/f1`, {
        method: 'PATCH',
        headers: { ...AUTH_HEADERS, 'content-type': 'application/json' },
        body: JSON.stringify({ value: 'Mochi' }),
      });
      expect(patchRes.status).toBe(200);
      const patchBody = (await patchRes.json()) as { success: boolean; fact: { detail: string } };
      expect(patchBody.success).toBe(true);
      expect(patchBody.fact.detail).toBe('dog name: Mochi');

      expect(state.rememberedCalls).toEqual([
        { method: 'DELETE', pathname: '/api/memories/remembered/f1' },
        { method: 'PATCH', pathname: '/api/memories/remembered/f1' },
      ]);
    });

    it('routes GET /api/memories/from-call to handleCallRememberedRoute', async () => {
      const since = Date.now() - 60_000;
      const res = await fetch(`${base}/api/memories/from-call?since=${since}`, {
        headers: AUTH_HEADERS,
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { items: Array<{ id: string }> };
      expect(body.items[0]?.id).toBe('f1');
      expect(state.fromCallCalls).toContainEqual({
        method: 'GET',
        pathname: '/api/memories/from-call',
      });
    });
  });

  describe('widened direct prefix guard in src/servers/api/index.ts (engagement fallthrough)', () => {
    beforeEach(() => {
      state.bypassEngagement = true;
    });

    it('dispatches all 4 Memory Lane endpoints via the /api/memories prefix guard instead of 404', async () => {
      const onThisDay = await fetch(`${base}/api/memories/on-this-day`, { headers: AUTH_HEADERS });
      expect(onThisDay.status).toBe(200);

      const highlights = await fetch(`${base}/api/memories/highlights`, { headers: AUTH_HEADERS });
      expect(highlights.status).toBe(200);

      const timeline = await fetch(`${base}/api/memories/timeline`, { headers: AUTH_HEADERS });
      expect(timeline.status).toBe(200);

      const reaction = await fetch(`${base}/api/memories/mem-1/reaction`, {
        method: 'PATCH',
        headers: { ...AUTH_HEADERS, 'content-type': 'application/json' },
        body: JSON.stringify({ reaction: 'loved' }),
      });
      expect(reaction.status).toBe(200);

      expect(state.memoriesCalls).toEqual([
        { method: 'GET', pathname: '/api/memories/on-this-day' },
        { method: 'GET', pathname: '/api/memories/highlights' },
        { method: 'GET', pathname: '/api/memories/timeline' },
        { method: 'PATCH', pathname: '/api/memories/mem-1/reaction' },
      ]);
    });

    it('still enforces 401 for unauthenticated requests hitting the widened guard', async () => {
      const res = await fetch(`${base}/api/memories/highlights`);
      expect(res.status).toBe(401);
      expect(state.memoriesCalls).toEqual([
        { method: 'GET', pathname: '/api/memories/highlights' },
      ]);
    });

    it('does not claim /api/memories/{known,remembered,from-call} inside handleMemoriesRoutes', async () => {
      const knownRes = await fetch(`${base}/api/memories/known`, { headers: AUTH_HEADERS });
      const rememberedRes = await fetch(`${base}/api/memories/remembered`, {
        headers: AUTH_HEADERS,
      });
      const fromCallRes = await fetch(`${base}/api/memories/from-call`, { headers: AUTH_HEADERS });

      expect(knownRes.status).toBe(404);
      expect(rememberedRes.status).toBe(404);
      expect(fromCallRes.status).toBe(404);
      expect(state.memoriesCalls).toEqual([
        { method: 'GET', pathname: '/api/memories/known' },
        { method: 'GET', pathname: '/api/memories/remembered' },
        { method: 'GET', pathname: '/api/memories/from-call' },
      ]);
    });
  });
});

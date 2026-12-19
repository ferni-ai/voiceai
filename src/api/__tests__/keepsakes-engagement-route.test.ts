/**
 * GET /api/keepsakes through the real engagement router (KEEPSAKE_ARTIFACTS).
 * The router drops any path isEngagementRoute doesn't claim before a route
 * sees it, so these rows go over real HTTP instead of calling handleKeepsakes
 * directly. Only the token check and the two stores are faked.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/identity/firebase-auth.js', () => ({
  verifyFirebaseToken: vi.fn(async (token: string) =>
    token.startsWith('tok-') ? { uid: `uid-${token.slice(4)}`, claims: {} } : null
  ),
  isVerifiedToken: (r: unknown) => r !== null && typeof r === 'object',
}));

const reads = vi.hoisted(() => [] as string[]);
vi.mock('../../services/stores/keepsakes-store.js', () => ({
  firestoreKeepsakesStore: () => ({
    listCards: async (userId: string) => {
      reads.push(userId);
      return [
        {
          sessionId: `${userId}-s1`,
          dateIso: '2026-12-14',
          title: 'What shifted today',
          whatWeNamed: 'A clean work boundary',
          whatShifted: 'Chose focus over guilt',
          oneTinyStep: null,
        },
      ];
    },
    listLetters: async () => [],
  }),
}));
vi.mock('../follow-through-upcoming-deps.js', () => ({
  firestoreHoldingDeps: async () => ({
    live: async () => [],
    forgottenMatcher: async () => () => false,
  }),
}));

const { handleEngagementRoutes } = await import('../engagement-routes.js');

let server: Server;
let base = '';
const handled: boolean[] = [];
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    void handleEngagementRoutes(req, res, url.pathname, url).then((claimed) => {
      handled.push(claimed);
      if (claimed) return;
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    });
  });
  await new Promise<void>((r) => {
    server.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(
  () =>
    new Promise<void>((r) => {
      server.close(() => r());
    })
);

beforeEach(() => {
  vi.stubEnv('KEEPSAKE_ARTIFACTS', 'on');
  reads.length = 0;
  handled.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const get = (path: string, token: string | null) =>
  fetch(`${base}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

describe('GET /api/keepsakes through the engagement router', () => {
  it('flag on: the router claims it and answers 401 without a signed-in caller', async () => {
    const res = await get('/api/keepsakes', null);

    expect(res.status).toBe(401);
    expect(handled).toEqual([true]);
    expect(reads).toEqual([]);
  });

  it("flag on, signed in: 200 with the caller's own cards, read for their uid only", async () => {
    const res = await get('/api/keepsakes?userId=uid-B', 'tok-A');
    const body = (await res.json()) as { cards: Array<{ sessionId: string }> };

    expect(res.status).toBe(200);
    expect(body.cards.map((c) => c.sessionId)).toEqual(['uid-A-s1']);
    expect(reads).toEqual(['uid-A']);
  });

  it('flag off: 404, exactly what an unknown path gets, and nothing is read', async () => {
    vi.stubEnv('KEEPSAKE_ARTIFACTS', 'off');

    const off = await get('/api/keepsakes', 'tok-A');
    const unknown = await get('/api/no-such-route', 'tok-A');

    expect(off.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(await off.text()).toBe(await unknown.text());
    expect(handled).toEqual([false, false]);
    expect(reads).toEqual([]);
  });

  it('control: /api/me/focus, a path the router already claims, also answers 401 without a caller', async () => {
    const res = await fetch(`${base}/api/me/focus`, { method: 'POST', body: '{}' });

    expect(res.status).toBe(401);
    expect(handled).toEqual([true]);
  });
});

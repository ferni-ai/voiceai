/**
 * The request identity layer (bindVerifiedIdentity) rewrites ?userId= and
 * x-user-id, but cannot see a JSON body. The share-card generator took
 * `body.userId` as the actor, so user A could publish a card in B's name.
 * These tests drive the real route handler over a real HTTP server,
 * behind the real identity layer, exactly as src/servers/api/index.ts mounts
 * them. Only the Firebase verifier and the data services are mocked.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const TOKENS: Record<string, { uid: string; admin?: boolean }> = {
  'tok-A': { uid: 'user-A' },
  'tok-admin': { uid: 'admin-1', admin: true },
};
vi.mock('../../../services/identity/firebase-auth.js', () => ({
  verifyFirebaseToken: vi.fn(async (token: string) => {
    const who = TOKENS[token];
    return who ? { uid: who.uid, claims: { admin: who.admin === true } } : null;
  }),
}));

// Cards persist through getFirestoreDb(); capture what gets written.
const savedCards = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const doc = () => ({ set: async (d: Record<string, unknown>) => void savedCards.push(d) });
  return { ...real, getFirestoreDb: () => ({ collection: () => ({ doc }) }) };
});

const { bindVerifiedIdentity } = await import('../../../servers/api/request-identity.js');
const { handleShareRoutes } = await import('../share-routes.js');

let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    void (async () => {
      // Same order as src/servers/api/index.ts, with production identity rules.
      await bindVerifiedIdentity(req, { NODE_ENV: 'production' });
      const url = new URL(req.url || '/', 'http://local');
      const handled = await handleShareRoutes(req, res, url.pathname);
      if (!handled) res.writeHead(404).end();
    })();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});
beforeEach(() => {
  vi.clearAllMocks();
  savedCards.length = 0;
});

async function post(path: string, body: unknown, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe('share cards are generated in the verified caller name only', () => {
  const data = { type: 'game-victory', gameType: 'quiz', gameDisplayName: 'Quiz', score: 9 };
  const card = { type: 'game-victory', data: { ...data, isPersonalBest: false } };

  it('user A naming user B is refused and no card is saved', async () => {
    const { status } = await post(
      '/api/share/cards/generate',
      { ...card, userId: 'user-B' },
      'tok-A'
    );
    expect(status).toBe(403);
    expect(savedCards).toEqual([]);
  });

  it('no credentials is 401 and no card is saved', async () => {
    const { status } = await post('/api/share/cards/generate', { ...card, userId: 'user-B' });
    expect(status).toBe(401);
    expect(savedCards).toEqual([]);
  });

  it('user A generating their own card still works, with or without userId', async () => {
    const own = await post('/api/share/cards/generate', { ...card, userId: 'user-A' }, 'tok-A');
    const implicit = await post('/api/share/cards/generate', card, 'tok-A');
    expect([own.status, implicit.status]).toEqual([200, 200]);
    expect(savedCards.map((c) => c.userId)).toEqual(['user-A', 'user-A']);
  });

  it('a verified admin may generate a card for the user they name', async () => {
    const { status } = await post(
      '/api/share/cards/generate',
      { ...card, userId: 'user-B' },
      'tok-admin'
    );
    expect(status).toBe(200);
    expect(savedCards.map((c) => c.userId)).toEqual(['user-B']);
  });
});

/**
 * An admin's own web session lists their own people.
 *
 * The web client sends the signed-in uid as X-User-Id on every call. The door
 * (bindVerifiedIdentity) took that header as an admin's named target and bound
 * no x-firebase-uid, so getUserId found nobody and GET /api/contacts answered
 * 401: an admin's "People You've Told Me About" panel came up blank. Real door,
 * real route, real services; only the token check and Firestore are replaced.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => {
  const docs: Record<string, Array<Record<string, unknown>>> = {};
  return { docs };
});

vi.mock('@google-cloud/firestore', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const query = (name: string) => {
    const q = {
      where: () => q,
      orderBy: () => q,
      limit: () => q,
      get: async () => {
        const docs = (store.docs[name] ?? []).map((d) => ({ id: String(d.id), data: () => d }));
        return { docs, size: docs.length, empty: docs.length === 0 };
      },
    };
    return q;
  };
  class Firestore {
    collection(name: string) {
      return {
        ...query(name),
        doc: () => ({ set: async () => undefined, delete: async () => undefined }),
      };
    }
  }
  return { ...actual, Firestore };
});

/** "Bearer admin:<uid>" is a verified admin, "Bearer user:<uid>" a verified user. */
const verified = (req: { headers: Record<string, string | undefined> }) => {
  const [kind, uid] = (req.headers.authorization ?? '').replace(/^Bearer /, '').split(':');
  return uid ? { userId: uid, isAdmin: kind === 'admin' } : null;
};
vi.mock('../auth-middleware.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  optionalAuthAsync: vi.fn(async (req: { headers: Record<string, string | undefined> }) =>
    verified(req)
  ),
  requireAuth: vi.fn(async (req: { headers: Record<string, string | undefined> }) => verified(req)),
  rateLimit: vi.fn(() => false),
}));

let server: Server;
let base: string;
const newUser = (): string => `own-session-${Math.random().toString(36).slice(2)}`;

beforeAll(async () => {
  const { handleContactsRoutes } = await import('../contacts-routes.js');
  const { bindVerifiedIdentity } = await import('../../servers/api/request-identity.js');
  server = createServer((req, res) => {
    void (async () => {
      await bindVerifiedIdentity(req, { NODE_ENV: 'production' });
      const url = new URL(req.url ?? '/', 'http://x');
      if (await handleContactsRoutes(req, res, url.pathname, url)) return;
      res.writeHead(404).end();
    })();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server?.close());
beforeEach(() => {
  store.docs = {};
});

/** One saved person for `uid`, as the panel reads them. */
function seedPerson(uid: string, name: string): void {
  const now = new Date().toISOString();
  store.docs.contact_relationships = [
    {
      id: 'r1',
      userId: uid,
      contactId: 'c1',
      name,
      relationship: 'family',
      topics: [],
      recentContext: [],
      lastInteraction: now,
      firstInteraction: now,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

/** GET /api/contacts the way the web client sends it: token plus its own uid as X-User-Id. */
async function listAs(kind: 'admin' | 'user', uid: string, xUserId = uid) {
  const res = await fetch(`${base}/api/contacts`, {
    headers: { authorization: `Bearer ${kind}:${uid}`, 'x-user-id': xUserId },
  });
  return { status: res.status, body: (await res.json()) as { contacts?: Array<{ name: string }> } };
}

describe('the people panel for a signed-in web session', () => {
  it('an admin sees their own people, not a 401', async () => {
    const uid = newUser();
    seedPerson(uid, 'Rosa Diaz');

    const listed = await listAs('admin', uid);

    expect(listed.status).toBe(200);
    expect(listed.body.contacts?.map((p) => p.name)).toEqual(['Rosa Diaz']);
  });

  it('a regular user sees their own people, as before', async () => {
    const uid = newUser();
    seedPerson(uid, 'Rosa Diaz');

    const listed = await listAs('user', uid);

    expect(listed.status).toBe(200);
    expect(listed.body.contacts?.map((p) => p.name)).toEqual(['Rosa Diaz']);
  });

  it("an admin's X-User-Id naming another user still binds no uid (unchanged)", async () => {
    const uid = newUser();
    seedPerson(uid, 'Rosa Diaz');

    const listed = await listAs('admin', uid, newUser());

    expect(listed.status).toBe(401);
    expect(listed.body.contacts).toBeUndefined();
  });
});

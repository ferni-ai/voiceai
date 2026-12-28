/**
 * Household members are stored on the caller's own household document.
 *
 * Real: the household route (JSON parsing, member defaults, cleanForFirestore). Faked: the
 * sign-in check and Firestore (an in-memory store, tests/helpers/fake-firestore).
 */
import { Readable } from 'stream';
import type http from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFakeFirestore } from '../../tests/helpers/fake-firestore.js';

const fake = await vi.hoisted(async () =>
  (await import('../../tests/helpers/fake-firestore.js')).newFakeFirestoreState()
);

vi.mock('../../utils/firebase-admin-app.js', async (importOriginal) => {
  const { createFakeFirestore } = await import('../../tests/helpers/fake-firestore.js');
  const db = createFakeFirestore(fake);
  return { ...(await importOriginal<object>()), getAdminFirestore: () => db() };
});
vi.mock('../auth-middleware.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requireAuth: vi.fn(async () => ({ userId: 'alice', isAdmin: false })),
  rateLimit: vi.fn(() => false),
}));

const { handleHouseholdRoutes } = await import('../household-routes.js');

function request(method: string, url: string, body?: object): http.IncomingMessage {
  const req = Readable.from(body ? [JSON.stringify(body)] : []) as unknown as http.IncomingMessage;
  Object.assign(req, { method, url, headers: { host: 'x', 'content-type': 'application/json' } });
  return req;
}

async function call(method: string, url: string, body?: object) {
  const res = { statusCode: 0, body: '' };
  const fakeRes = {
    setHeader: vi.fn(),
    writeHead: vi.fn((code: number) => {
      res.statusCode = code;
    }),
    end: vi.fn((data?: string) => {
      res.body = data ?? '';
    }),
  };
  await handleHouseholdRoutes(
    request(method, url, body),
    fakeRes as unknown as http.ServerResponse,
    url
  );
  return res;
}

const members = () => (fake.docs.get('households/alice')?.members ?? []) as unknown[];
const SAM = {
  id: 'm1',
  name: 'Sam',
  relationship: 'sibling',
  voiceEnrolled: false,
  preferences: {},
};

beforeEach(() => {
  resetFakeFirestore(fake);
  fake.docs.set('households/alice', { userId: 'alice', members: [SAM] });
});

describe('household members', () => {
  it('adding a member stores it next to the members already there', async () => {
    const res = await call('POST', '/api/household/alice/members', {
      name: 'Robin',
      relationship: 'partner',
    });

    expect(res.statusCode).toBe(201);
    const { member } = JSON.parse(res.body) as { member: { id: string } };
    expect(members()).toEqual([
      SAM,
      {
        id: member.id,
        name: 'Robin',
        relationship: 'partner',
        voiceEnrolled: false,
        preferences: {},
      },
    ]);
  });

  it('removing a member drops only that member', async () => {
    fake.docs.set('households/alice', {
      userId: 'alice',
      members: [SAM, { ...SAM, id: 'm2', name: 'Robin' }],
    });

    const res = await call('DELETE', '/api/household/alice/members/m2');

    expect(res.statusCode).toBe(200);
    expect(members()).toEqual([SAM]);
  });
});

/**
 * Outreach writes act on the verified caller, never on a userId the body names.
 *
 * These routes took `body.userId` as given from any signed-in user, so user A could:
 * - point user B's outreach texts and emails at A's own phone (POST /api/outreach/contact),
 * - send B an SMS/email/call worded by A (POST /api/outreach/test/send),
 * - rewrite the context Ferni uses to message B (POST /api/outreach/context),
 * - register B for outreach (POST /api/outreach/register).
 *
 * Each test sends a real HTTP request, with a Bearer token, through the REAL route
 * handler and the REAL auth middleware. Only Firebase token verification and the
 * outreach data/delivery services are mocked.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const tokens: Record<string, { uid: string; admin?: boolean }> = {
  'tok-A': { uid: 'uid-A' },
  'tok-admin': { uid: 'admin-1', admin: true },
};
vi.mock('../../services/identity/firebase-auth.js', () => ({
  verifyFirebaseToken: vi.fn(async (token: string) => {
    const t = tokens[token];
    return t ? { uid: t.uid, claims: { admin: t.admin === true }, isAnonymous: false } : null;
  }),
}));

const outreach = vi.hoisted(() => ({
  registerUserForOutreach: vi.fn(),
  updateUserContext: vi.fn(),
  setUserContactInfo: vi.fn(async () => undefined),
  textUser: vi.fn(async () => ({ success: true })),
  emailUser: vi.fn(async () => ({ success: true })),
  callUser: vi.fn(async () => ({ success: true })),
  createVerificationCode: vi.fn(async () => ({ code: '123456', expiresAt: 0 })),
}));
vi.mock('../../services/outreach/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/outreach/index.js')>()),
  registerUserForOutreach: outreach.registerUserForOutreach,
  updateUserContext: outreach.updateUserContext,
}));
// The code send itself is tested in verification-text.test.ts; here only whose code is made.
vi.mock('../../services/outreach/verification-text.js', () => ({
  textVerificationCode: async (_u: string, p: string, make: (e164: string) => Promise<string>) => {
    await make(p);
    return { sent: true };
  },
}));
vi.mock('../../tools/domains/proactive/outreach/index.js', () => ({
  setUserContactInfo: outreach.setUserContactInfo,
  textUser: outreach.textUser,
  emailUser: outreach.emailUser,
  callUser: outreach.callUser,
}));
vi.mock('../../services/trust-and-identity/verification-store.js', () => ({
  createVerificationCode: outreach.createVerificationCode,
  verifyCode: vi.fn(async () => ({ valid: true })),
}));

const { handleOutreachRoutes } = await import('../outreach.routes.js');

let server: Server;
let base = '';
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    void handleOutreachRoutes(req, res, url.pathname, url);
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
beforeEach(() => vi.clearAllMocks());

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

/** Outreach writes, the service each drives, and the user argument it received. */
const outreachWrites = [
  {
    path: '/api/outreach/contact',
    body: { phone: '+15550001111' },
    service: outreach.setUserContactInfo,
  },
  {
    path: '/api/outreach/test/send',
    body: { channel: 'sms', message: 'hi' },
    service: outreach.textUser,
  },
  {
    path: '/api/outreach/context',
    body: { context: { recentTopics: ['x'] } },
    service: outreach.updateUserContext,
  },
  { path: '/api/outreach/register', body: {}, service: outreach.registerUserForOutreach },
  {
    path: '/api/outreach/verify-phone',
    body: { phone: '+15550001111' },
    service: outreach.createVerificationCode,
  },
];

describe.each(outreachWrites)('POST $path', ({ path, body, service }) => {
  it('refuses user A naming user B, and never touches B', async () => {
    const res = await post(path, { ...body, userId: 'uid-B' }, 'tok-A');
    expect(res.status).toBe(403);
    expect(service).not.toHaveBeenCalled();
  });

  it('acts on the signed-in caller when they name themselves', async () => {
    const res = await post(path, { ...body, userId: 'uid-A' }, 'tok-A');
    expect(res.status).toBe(200);
    expect(service).toHaveBeenCalledTimes(1);
    expect((service.mock.calls[0] as unknown[])[0]).toBe('uid-A');
  });

  it('lets an admin act for the user they name', async () => {
    const res = await post(path, { ...body, userId: 'uid-B' }, 'tok-admin');
    expect(res.status).toBe(200);
    expect((service.mock.calls[0] as unknown[])[0]).toBe('uid-B');
  });

  it('refuses a request with no verified identity', async () => {
    const res = await post(path, { ...body, userId: 'uid-B' });
    expect(res.status).toBe(401);
    expect(service).not.toHaveBeenCalled();
  });
});

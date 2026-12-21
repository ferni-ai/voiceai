/**
 * The people a user names stay out of the API's logs (#4978 part k). The integrations handler
 * answers real HTTP requests (only token checks and the services behind it are stubbed), the
 * Twilio routes register a pending call, and every log call is recorded.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  calls: [] as Array<{ level: string; fields: unknown; msg?: string }>,
}));

vi.mock('../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown, msg?: string): void => {
      h.calls.push({ level, fields, msg });
    };
  const logger = {
    trace: record('trace'),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    fatal: record('fatal'),
    child: () => logger,
  };
  return { ...real, getLogger: () => logger, createLogger: () => logger };
});
vi.mock('../../services/identity/firebase-auth.js', () => ({
  verifyFirebaseToken: async (token: string) =>
    token === 'tok-A' ? { uid: 'uid-A', claims: {}, isAnonymous: false } : null,
}));
vi.mock('../../services/social-graph/index.js', () => ({ addImportantDate: () => true }));
vi.mock('../../services/context-awareness/location-calendar.js', () => ({
  saveLocation: () => undefined,
}));

const { handleIntegrationsRoutes } = await import('../v1/integrations/handler.js');
const { registerPendingCall } = await import('../twilio-routes.js');

const NAME = 'Odalys Fenwick';

let server: Server;
let base = '';
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    void handleIntegrationsRoutes(req, res, url.pathname, url);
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
  h.calls.length = 0;
});

const post = (path: string, body: unknown): Promise<Response> =>
  fetch(`${base}/api/v1/integrations${path}`, {
    method: 'POST',
    headers: { authorization: 'Bearer tok-A', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** No log line holds the name, a place named for the person, or their date. */
function expectNothingSaid(): void {
  for (const c of h.calls)
    expect(JSON.stringify(c).toLowerCase()).not.toMatch(/odalys|fenwick|03-14/);
}

describe('people the user names stay out of the API logs', () => {
  it('integrations: an important date for a person, and a place named for them', async () => {
    expect(
      (
        await post('/social-graph/person/p-1/date', {
          personName: NAME,
          date: '03-14',
          type: 'birthday',
        })
      ).status
    ).toBe(200);
    expect(
      (
        await post('/calendar/location/save', {
          name: "Odalys's apartment",
          type: 'social',
          latitude: 40.76,
          longitude: -111.89,
        })
      ).status
    ).toBe(200);
    const added = h.calls.find((c) => c.msg === 'Important date added')?.fields;
    expect(added).toMatchObject({ userId: 'uid-A', type: 'birthday' });
    expect(h.calls.find((c) => c.msg === 'Location saved')?.fields).toMatchObject({
      userId: 'uid-A',
      type: 'social',
    });
    expectNothingSaid();
  });

  it('twilio routes: a pending call registered for a named recipient', async () => {
    await registerPendingCall('CA-test-1', {
      recipientName: NAME,
      personaId: 'ferni',
      purpose: 'intro',
    });
    expect(h.calls.find((c) => c.msg === 'Registered pending call')?.fields).toMatchObject({
      callSid: 'CA-test-1',
    });
    expectNothingSaid();
  });
});

/**
 * Durable Outreach Preferences & Pause Tests
 *
 * Verifies all Web UI preference fields persist to `bogle_users/{uid}.outreachPreferences`,
 * survive cold starts via GET /api/outreach/preferences, and pause/resume persist and clear `pauseUntil`.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeUserDocs } from '../../services/messaging/__tests__/fake-user-docs.js';

const h = vi.hoisted(() => ({
  body: {} as unknown,
  db: null as unknown,
}));

vi.mock('../auth-middleware.js', () => ({
  rateLimit: () => false,
  requireAuth: async () => ({ userId: 'u-durable', authMethod: 'firebase', isAdmin: false }),
}));
vi.mock('../helpers.js', () => ({
  handleCorsPreflightIfNeeded: () => false,
  parseBody: async () => h.body,
  parseRequestBody: async () => h.body,
  sendJsonResponse: (res: ServerResponse, status: number, data: unknown) => {
    res.writeHead(status);
    res.end(JSON.stringify(data));
  },
}));
vi.mock('../../services/identity/firebase-auth.js', () => ({
  getFirebaseUser: async () => ({ phoneNumber: '+15550001111' }),
}));
vi.mock('../../services/superhuman/firestore-utils.js', () => ({
  getFirestoreDb: () => h.db,
}));
vi.mock('../../services/outreach/web-push-flag.js', () => ({
  webPushDeliveryOn: async () => false,
}));

let store: ReturnType<typeof fakeUserDocs>;

async function hit(path: string, method: string, body?: unknown) {
  h.body = body ?? {};
  const { handleOutreachRoutes } = await import('../outreach.routes.js');
  let status = 0;
  let raw = '{}';
  const res = {
    writeHead: (code: number) => (status = code),
    end: (data: string) => (raw = data),
  } as unknown as ServerResponse;
  await handleOutreachRoutes(
    { method, headers: {}, url: `/api/outreach${path}` } as IncomingMessage,
    res,
    `/api/outreach${path}`,
    new URL(`http://localhost/api/outreach${path}`)
  );
  return { status, json: JSON.parse(raw) as Record<string, any> };
}

describe('Durable outreach preferences and pauseUntil', () => {
  beforeEach(() => {
    vi.resetModules();
    store = fakeUserDocs({
      'u-durable': { outreachPreferences: { enabled: true, channels: [] } },
    });
    h.db = store.db;
  });

  it('persists all Web UI preference fields (including flat quietHoursStart/End) and reads them back after cold start', async () => {
    const saveRes = await hit('/preferences', 'POST', {
      preferences: {
        enabled: true,
        allowedChannels: ['sms', 'email'],
        disclosureVersion: '2026-10-18',
        preferredChannel: 'sms',
        proactiveFrequency: 'gentle',
        quietHoursStart: '22:30',
        quietHoursEnd: '07:15',
        maxPerDay: 2,
        maxPerWeek: 6,
        quietDays: [0, 6],
      },
    });
    expect(saveRes.status).toBe(200);

    const stored = (store.docs.get('u-durable') as Record<string, any>).outreachPreferences;
    expect(stored).toMatchObject({
      enabled: true,
      channels: ['sms', 'email'],
      preferredChannel: 'sms',
      proactiveFrequency: 'gentle',
      quietHours: { enabled: true, start: '22:30', end: '07:15' },
      maxPerDay: 2,
      maxPerWeek: 6,
      quietDays: [0, 6],
    });

    // Simulate cold start (reset module state so in-memory OutreachDecisionEngine is wiped)
    vi.resetModules();
    const getRes = await hit('/preferences', 'GET');
    expect(getRes.status).toBe(200);
    expect(getRes.json.outreachEnabled).toBe(true);
    expect(getRes.json.allowedChannels).toEqual(['sms', 'email']);
    expect(getRes.json.preferences).toMatchObject({
      preferredChannel: 'sms',
      proactiveFrequency: 'gentle',
      quietHours: { start: '22:30', end: '07:15' },
      quietHoursStart: '22:30',
      quietHoursEnd: '07:15',
      maxPerDay: 2,
      maxPerWeek: 6,
      quietDays: [0, 6],
    });
  });

  it('accepts nested quietHours and channels field names too', async () => {
    const saveRes = await hit('/preferences', 'POST', {
      preferences: {
        channels: ['email', 'voice_call'],
        quietHours: { start: '21:00', end: '08:00' },
        maxPerDay: 1,
      },
    });
    expect(saveRes.status).toBe(200);
    const stored = (store.docs.get('u-durable') as Record<string, any>).outreachPreferences;
    expect(stored.channels).toEqual(['email', 'voice_call']);
    expect(stored.quietHours).toEqual({ enabled: true, start: '21:00', end: '08:00' });
    expect(stored.maxPerDay).toBe(1);
  });

  it('persists pauseUntil ISO timestamp on POST /pause with durationDays and clears it on POST /resume', async () => {
    const before = Date.now();
    const pauseRes = await hit('/pause', 'POST', { durationDays: 5 });
    expect(pauseRes.status).toBe(200);
    expect(typeof pauseRes.json.pauseUntil).toBe('string');

    const storedAfterPause = (store.docs.get('u-durable') as Record<string, any>)
      .outreachPreferences;
    expect(storedAfterPause.enabled).toBe(false);
    const pauseMs = Date.parse(storedAfterPause.pauseUntil);
    expect(pauseMs).toBeGreaterThanOrEqual(before + 4.9 * 86_400_000);
    expect(pauseMs).toBeLessThanOrEqual(Date.now() + 5.1 * 86_400_000);

    // Cold-start GET returns pauseUntil
    vi.resetModules();
    const getPaused = await hit('/preferences', 'GET');
    expect(getPaused.json.outreachEnabled).toBe(false);
    expect(getPaused.json.pauseUntil).toBe(storedAfterPause.pauseUntil);

    // Resume clears pauseUntil
    const resumeRes = await hit('/resume', 'POST', {});
    expect(resumeRes.status).toBe(200);
    const storedAfterResume = (store.docs.get('u-durable') as Record<string, any>)
      .outreachPreferences;
    expect(storedAfterResume.enabled).toBe(true);
    expect(storedAfterResume.pauseUntil).toBeNull();
  });

  it('rejects out-of-range or invalid durationDays (e.g. 1e9, -1, 0, NaN) with 400 instead of RangeError 500', async () => {
    for (const bad of [1e9, 366, 0, -5, 'seven']) {
      const res = await hit('/pause', 'POST', { durationDays: bad });
      expect(res.status).toBe(400);
      expect(res.json.success).toBe(false);
    }
    const stored = (store.docs.get('u-durable') as Record<string, any>).outreachPreferences;
    expect(stored.enabled).toBe(true);
  });
});

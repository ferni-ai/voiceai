/**
 * Widget SDK routes: each row drives handleWidgetRoutes with a request and checks
 * what the route answers and what it stores.
 *
 * The per-IP limit is not the widget route's job: every /api/ request counts against
 * the server-wide limit (api/global-rate-limit.ts), tested in
 * api/__tests__/rate-limit-route-buckets.test.ts.
 *
 * @module tests/widget-routes
 */

import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  widgets: new Map<string, Record<string, unknown>>(),
  saved: [] as Array<Record<string, unknown>>,
}));

vi.mock('../utils/interval-manager.js', () => ({ registerInterval: vi.fn() }));

vi.mock('../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async (req: IncomingMessage, res: ServerResponse) => {
    const header = req.headers.authorization;
    if (!header) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Authentication required' }));
      return null;
    }
    return { userId: header.replace('Bearer ', ''), isAdmin: false };
  }),
}));

vi.mock('../services/stores/widget-store.js', () => ({
  loadStoredWidget: vi.fn(async (id: string) => h.widgets.get(id) ?? null),
  saveStoredWidget: vi.fn(async (config: Record<string, unknown>) => {
    h.saved.push(config);
    h.widgets.set(config.widgetId as string, config);
  }),
  listStoredOwnerWidgets: vi.fn(async (ownerId: string) =>
    [...h.widgets.values()].filter((w) => w.ownerId === ownerId)
  ),
  deleteStoredWidget: vi.fn(async (id: string) => {
    h.widgets.delete(id);
  }),
}));

const { handleWidgetRoutes } = await import('../api/widget-routes.js');

function makeReq(method: string, url: string, body?: unknown, headers?: Record<string, string>) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  let emitted = false;
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = { ...(headers ?? {}) };
  const origOn = req.on.bind(req);
  req.on = ((event: string | symbol, listener: (...args: unknown[]) => void) => {
    origOn(event, listener);
    if (event === 'end' && !emitted) {
      emitted = true;
      void Promise.resolve().then(() => {
        if (payload) req.emit('data', Buffer.from(payload));
        req.emit('end');
      });
    }
    return req;
  }) as IncomingMessage['on'];
  return req;
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>
) {
  let status = 0;
  let text = '';
  const resHeaders: Record<string, string> = {};
  const res = {
    setHeader: (k: string, v: string) => {
      resHeaders[k.toLowerCase()] = String(v);
    },
    writeHead: (code: number, hdrs?: Record<string, string>) => {
      status = code;
      for (const [k, v] of Object.entries(hdrs ?? {})) resHeaders[k.toLowerCase()] = String(v);
    },
    end: (chunk?: string) => {
      if (chunk) text += chunk;
    },
  } as unknown as ServerResponse;
  const handled = await handleWidgetRoutes(makeReq(method, path, body, headers), res, path);
  return { handled, status, text, headers: resHeaders, json: () => JSON.parse(text || '{}') };
}

const OWNER = { authorization: 'Bearer owner-1' };
const SITE = { origin: 'https://shop.example.com' };
let seq = 0;

/** A stored widget with its own id, so the route's per-widget counters start at zero. */
function seedWidget(overrides: Record<string, unknown> = {}) {
  seq += 1;
  const widgetId = `wgt_seed_${seq}`;
  h.widgets.set(widgetId, {
    widgetId,
    personaId: 'ferni',
    allowedDomains: ['shop.example.com'],
    displayName: 'Shop helper',
    dailyLimit: 3,
    sessionDurationMinutes: 15,
    createdAt: '2026-12-26T00:00:00.000Z',
    ownerId: 'owner-1',
    ...overrides,
  });
  return widgetId;
}

beforeEach(() => {
  h.widgets.clear();
  h.saved.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('POST /api/widget/register', () => {
  it('refuses a caller with no sign-in and stores nothing', async () => {
    const r = await call('POST', '/api/widget/register', {
      displayName: 'Shop helper',
      allowedDomains: ['shop.example.com'],
    });
    expect(r.status).toBe(401);
    expect(h.saved).toHaveLength(0);
  });

  it.each([
    ['no displayName', { allowedDomains: ['shop.example.com'] }],
    ['no allowedDomains', { displayName: 'Shop helper' }],
    ['an empty allowedDomains', { displayName: 'Shop helper', allowedDomains: [] }],
  ])('answers 400 and stores nothing for %s', async (_label, body) => {
    const r = await call('POST', '/api/widget/register', body, OWNER);
    expect(r.status).toBe(400);
    expect(h.saved).toHaveLength(0);
  });

  it('stores the signed-in owner with defaults of 100 a day, 15 minutes and Ferni', async () => {
    const r = await call(
      'POST',
      '/api/widget/register',
      { displayName: 'Shop helper', allowedDomains: ['shop.example.com'] },
      OWNER
    );
    expect(r.status).toBe(201);
    expect(h.saved).toHaveLength(1);
    expect(h.saved[0]).toMatchObject({
      ownerId: 'owner-1',
      personaId: 'ferni',
      dailyLimit: 100,
      sessionDurationMinutes: 15,
    });
    expect(r.json().widgetId).toBe(h.saved[0].widgetId);
    expect(r.json().widgetId).toMatch(/^wgt_[0-9a-f]{32}$/);
  });

  it('caps an asked-for limit at 1000 a day and 60 minutes', async () => {
    await call(
      'POST',
      '/api/widget/register',
      {
        displayName: 'Shop helper',
        allowedDomains: ['shop.example.com'],
        dailyLimit: 50_000,
        sessionDurationMinutes: 600,
      },
      OWNER
    );
    expect(h.saved[0]).toMatchObject({ dailyLimit: 1000, sessionDurationMinutes: 60 });
  });
});

describe('POST /api/widget/session', () => {
  it('answers 400 for a widget id that is not a valid document id', async () => {
    const r = await call('POST', '/api/widget/session', { widgetId: 'a/b' }, SITE);
    expect(r.status).toBe(400);
  });

  it('answers 404 for a widget nobody registered', async () => {
    const r = await call('POST', '/api/widget/session', { widgetId: 'wgt_missing' }, SITE);
    expect(r.status).toBe(404);
  });

  it('refuses a page whose origin is not one of the allowed domains', async () => {
    const widgetId = seedWidget();
    const refused = await call(
      'POST',
      '/api/widget/session',
      { widgetId },
      { origin: 'https://other.org' }
    );
    expect(refused.status).toBe(403);
    const allowed = await call('POST', '/api/widget/session', { widgetId }, SITE);
    expect(allowed.status).toBe(200);
  });

  it('answers 429 once the day has used the widget limit', async () => {
    const widgetId = seedWidget({ dailyLimit: 2 });
    const first = await call('POST', '/api/widget/session', { widgetId }, SITE);
    const second = await call('POST', '/api/widget/session', { widgetId }, SITE);
    const third = await call('POST', '/api/widget/session', { widgetId }, SITE);
    expect([first.status, second.status, third.status]).toEqual([200, 200, 429]);
  });

  it('ends the session after the widget duration', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T12:00:00.000Z'));
    const widgetId = seedWidget({ sessionDurationMinutes: 20 });
    const r = await call('POST', '/api/widget/session', { widgetId }, SITE);
    expect(r.json().expiresAt).toBe(Date.parse('2026-12-26T12:20:00.000Z'));
  });

  it('hands out a random 48-hex-digit session id, different each time', async () => {
    const widgetId = seedWidget();
    const a = (await call('POST', '/api/widget/session', { widgetId }, SITE)).json().sessionId;
    const b = (await call('POST', '/api/widget/session', { widgetId }, SITE)).json().sessionId;
    expect(a).toMatch(/^ses_[0-9a-f]{48}$/);
    expect(b).toMatch(/^ses_[0-9a-f]{48}$/);
    expect(a).not.toBe(b);
  });
});

describe('GET /api/widget/config/:id', () => {
  it('refuses a page whose origin is not one of the allowed domains', async () => {
    const widgetId = seedWidget();
    const refused = await call('GET', `/api/widget/config/${widgetId}`, undefined, {
      origin: 'https://other.org',
    });
    expect(refused.status).toBe(403);
    const allowed = await call('GET', `/api/widget/config/${widgetId}`, undefined, SITE);
    expect(allowed.status).toBe(200);
    expect(allowed.json()).toMatchObject({ widgetId, displayName: 'Shop helper' });
    expect(allowed.json()).not.toHaveProperty('ownerId');
  });
});

describe('GET /api/widget/list', () => {
  it("counts today's sessions for each of the owner's widgets", async () => {
    const widgetId = seedWidget();
    seedWidget({ ownerId: 'someone-else' });
    await call('POST', '/api/widget/session', { widgetId }, SITE);
    await call('POST', '/api/widget/session', { widgetId }, SITE);
    const r = await call('GET', '/api/widget/list', undefined, OWNER);
    expect(r.json().widgets).toEqual([expect.objectContaining({ widgetId, todayUsage: 2 })]);
  });
});

describe('GET /api/widget/embed.js', () => {
  it('serves the embed script as JavaScript', async () => {
    const r = await call('GET', '/api/widget/embed.js');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/javascript');
    expect(r.text).toContain("'/api/widget/session'");
  });
});

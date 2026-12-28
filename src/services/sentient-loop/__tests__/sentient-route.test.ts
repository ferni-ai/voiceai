import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setBackgroundHoldReader } from '../../../utils/minor-care-background-hold.js';
import { handleFrontierLoopRoutes } from '../../../servers/api/routes/frontier-loop.js';

const routeDb = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('../../../api/auth-middleware.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requireAuth: async (req: IncomingMessage) => ({
    userId: String(req.headers['x-test-uid'] ?? 'u-route-1'),
  }),
}));

vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getFirestoreDb: () => routeDb.current,
}));

function makeRouteDb(): Firestore {
  const emptySnap = { docs: [], exists: false, data: () => undefined };
  const doc = {
    collection: () => query,
    get: async () => emptySnap,
  };
  const query = {
    doc: () => doc,
    where: () => query,
    orderBy: () => query,
    limit: () => ({ get: async () => emptySnap }),
    get: async () => emptySnap,
  };
  const db = { collection: () => ({ doc: () => doc }) };
  return db as unknown as Firestore;
}

function makeReq(body: Record<string, unknown>, uid = 'u-route-1'): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = 'POST';
  req.headers = { 'content-type': 'application/json', 'x-test-uid': uid };
  Object.defineProperty(req, 'socket', { value: { remoteAddress: '127.0.0.1' } });
  let sent = false;
  req.on('newListener', (event: string) => {
    if (event !== 'end' || sent) return;
    sent = true;
    setTimeout(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
    }, 0);
  });
  return req;
}

function makeRes(): {
  res: ServerResponse;
  status: () => number;
  json: () => Record<string, unknown>;
} {
  let code = 0;
  let raw = '';
  const res = {
    get headersSent() {
      return code !== 0;
    },
    writeHead(statusCode: number) {
      code = statusCode;
      return res;
    },
    end(chunk?: string) {
      if (chunk) raw += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, json: () => JSON.parse(raw) as Record<string, unknown> };
}

describe('frontier-loop production route wiring for SENTIENT_CLOSED_LOOP_ENGINE', () => {
  const savedLoop = process.env.FRONTIER_COGNITIVE_LOOP;
  const savedSentient = process.env.SENTIENT_CLOSED_LOOP_ENGINE;

  afterEach(() => {
    setBackgroundHoldReader(undefined);
    routeDb.current = null;
    if (savedLoop === undefined) delete process.env.FRONTIER_COGNITIVE_LOOP;
    else process.env.FRONTIER_COGNITIVE_LOOP = savedLoop;
    if (savedSentient === undefined) delete process.env.SENTIENT_CLOSED_LOOP_ENGINE;
    else process.env.SENTIENT_CLOSED_LOOP_ENGINE = savedSentient;
  });

  it('keeps directive response unchanged when SENTIENT_CLOSED_LOOP_ENGINE is off', async () => {
    process.env.FRONTIER_COGNITIVE_LOOP = 'on';
    delete process.env.SENTIENT_CLOSED_LOOP_ENGINE;
    routeDb.current = makeRouteDb();
    const out = makeRes();
    const handled = await handleFrontierLoopRoutes(
      makeReq({ utteranceText: 'Help me plan my week', domain: 'career' }),
      out.res,
      '/api/agents/cognitive-loop/directive'
    );
    expect(handled).toBe(true);
    expect(out.status()).toBe(200);
    const body = out.json();
    expect(body.sentient).toBeUndefined();
    expect(String((body.directive as { promptDirective: string }).promptDirective)).not.toContain(
      '[SENTIENT_SUFFIX]'
    );
  });

  it('appends [SENTIENT_SUFFIX] when on for a clean caller and fails closed on safetyHold', async () => {
    process.env.FRONTIER_COGNITIVE_LOOP = 'on';
    process.env.SENTIENT_CLOSED_LOOP_ENGINE = 'on';
    setBackgroundHoldReader(async () => false);
    routeDb.current = makeRouteDb();

    const okOut = makeRes();
    await handleFrontierLoopRoutes(
      makeReq({ utteranceText: 'Help me plan my week', domain: 'career' }),
      okOut.res,
      '/api/agents/cognitive-loop/directive'
    );
    const okBody = okOut.json();
    expect((okBody.sentient as { suppressed: boolean }).suppressed).toBe(false);
    expect(String((okBody.directive as { promptDirective: string }).promptDirective)).toContain(
      '[SENTIENT_SUFFIX]'
    );

    const heldOut = makeRes();
    await handleFrontierLoopRoutes(
      makeReq({ utteranceText: 'Help me plan my week', domain: 'career', safetyHold: true }),
      heldOut.res,
      '/api/agents/cognitive-loop/directive'
    );
    const heldBody = heldOut.json();
    expect(heldBody.sentient).toEqual({
      suppressed: true,
      reason: 'crisis_or_minor_hold',
      directive: null,
      estimatedTokens: 0,
    });
    expect(
      String((heldBody.directive as { promptDirective: string }).promptDirective)
    ).not.toContain('[SENTIENT_SUFFIX]');
  });
});

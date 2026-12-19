import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTypedRouteComposer, defineTypedRoute } from '../typed-route-composer.js';

function createMockReq(
  method: string,
  body?: unknown,
  headers: Record<string, string> = {}
): IncomingMessage {
  const chunks = body !== undefined ? [Buffer.from(JSON.stringify(body), 'utf8')] : [];
  const req = Readable.from(chunks) as unknown as IncomingMessage;
  req.method = method;
  req.headers = headers;
  return req;
}

function createMockRes(): {
  res: ServerResponse;
  status: () => number;
  headers: Record<string, string>;
  json: () => unknown;
} {
  let code = 200;
  let payload = '';
  const headers: Record<string, string> = {};
  const res = {
    setHeader(key: string, value: string): void {
      headers[key.toLowerCase()] = value;
    },
    writeHead(statusCode: number, hdrs?: Record<string, string>): ServerResponse {
      code = statusCode;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) {
          headers[k.toLowerCase()] = v;
        }
      }
      return res;
    },
    end(chunk?: string): ServerResponse {
      if (chunk !== undefined) payload += chunk;
      return res;
    },
  } as unknown as ServerResponse;

  return {
    res,
    status: () => code,
    headers,
    json: () => (payload !== '' ? (JSON.parse(payload) as unknown) : null),
  };
}

describe('typed-route-composer', () => {
  it('enforces default-deny auth, Zod validation, allowlisted CORS, and traceparent echo', async () => {
    const trace = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const handler = createTypedRouteComposer(
      [
        defineTypedRoute({
          method: 'POST',
          path: '/api/demo/ping',
          auth: 'admin',
          bodySchema: z.object({ ping: z.string().min(1) }),
          handler: async ({ body, traceparent }) => {
            await Promise.resolve();
            return { data: { pong: body.ping, traceparent } };
          },
        }),
      ],
      {
        authenticateAdmin: async (_req, res) => {
          await Promise.resolve();
          if (_req.headers['x-admin-key'] !== 'ok') {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'unauthorized' }));
            return null;
          }
          return { userId: 'admin-1', authMethod: 'api_key', isAdmin: true, isDevMode: false };
        },
      }
    );

    const deniedRes = createMockRes();
    await handler(
      createMockReq('POST', { ping: 'hi' }, { origin: 'https://evil.example' }),
      deniedRes.res,
      '/api/demo/ping'
    );
    expect(deniedRes.status()).toBe(401);
    expect(deniedRes.headers['access-control-allow-origin']).toBeUndefined();

    const okRes = createMockRes();
    await handler(
      createMockReq(
        'POST',
        { ping: 'hello' },
        {
          origin: 'https://app.ferni.ai',
          'x-admin-key': 'ok',
          traceparent: trace,
        }
      ),
      okRes.res,
      '/api/demo/ping'
    );
    expect(okRes.status()).toBe(200);
    expect(okRes.headers['access-control-allow-origin']).toBe('https://app.ferni.ai');
    expect(okRes.headers.traceparent).toBe(trace);
    expect(okRes.json()).toEqual({ pong: 'hello', traceparent: trace });
  });

  it('rejects rate-limited callers with 429 and Retry-After', async () => {
    const handler = createTypedRouteComposer([
      {
        method: 'GET',
        path: '/api/demo/health',
        auth: 'public',
        rateLimitCheck: () => ({ allowed: false, retryAfterSeconds: 30 }),
        handler: async () => {
          await Promise.resolve();
          return { data: { ok: true } };
        },
      },
    ]);

    const limitedRes = createMockRes();
    await handler(createMockReq('GET'), limitedRes.res, '/api/demo/health');
    expect(limitedRes.status()).toBe(429);
    expect(limitedRes.headers['retry-after']).toBe('30');
  });
});

/**
 * The landing AI routes are public and each POST may reach Gemini, so with
 * LANDING_AI on they share one per-visitor bucket: the 31st call in a minute
 * from one address gets a 429 and never reaches a handler.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limitLandingAi } from '../landing-ai-limit.js';

/** landing-ai-limit.ts's bucket: 30 calls a minute per visitor. */
const LANDING_AI_PER_IP_PER_MINUTE = 30;

let server: Server;
let base = '';
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://local');
    if (limitLandingAi(req, res, url.pathname, req.method || 'GET')) return;
    res.writeHead(200).end('{}');
  });
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', done);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((done) => {
    server.close(() => done());
  });
});

const post = async (path: string): Promise<number> =>
  (await fetch(`${base}${path}`, { method: 'POST', body: '{}' })).status;

describe('landing AI calls per visitor', () => {
  it('allows the first calls in a minute and refuses the one after the limit', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < LANDING_AI_PER_IP_PER_MINUTE; i++) {
      // eslint-disable-next-line no-await-in-loop -- the order of calls is the point
      statuses.push(await post(i % 2 ? '/api/landing/ai/faq' : '/api/landing/ai/hover-preview'));
    }
    expect(statuses.every((s) => s === 200)).toBe(true);
    expect(await post('/api/landing/ai/persona-preview')).toBe(429);
  });

  it('leaves other landing routes and reads alone', async () => {
    expect(await post('/api/landing/experiments/track/batch')).toBe(200);
    expect((await fetch(`${base}/api/landing/ai/social-proof`)).status).toBe(200);
  });
});

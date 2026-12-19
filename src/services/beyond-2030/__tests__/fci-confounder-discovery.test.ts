import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handleBeyond2030FciRoutes } from '../../../servers/api/routes/beyond2030-fci.js';
import { discoverConfoundedPag } from '../fci-confounder-discovery.js';

function makeRng(seedStart: number): () => number {
  let seed = seedStart >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
}

function makeMockReq(method: string, body?: unknown): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = { 'content-type': 'application/json' };
  process.nextTick(() => {
    if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)));
    req.emit('end');
  });
  return req;
}

function makeMockRes() {
  let statusCode = 0;
  let rawBody = '';
  const resObj = {
    headersSent: false,
    writeHead(code: number) {
      statusCode = code;
      resObj.headersSent = true;
      return resObj;
    },
    end(chunk?: string) {
      if (chunk) rawBody += chunk;
      return resObj;
    },
  };
  return {
    res: resObj as unknown as ServerResponse,
    status: () => statusCode,
    body: () => (rawBody ? JSON.parse(rawBody) : null),
  };
}

describe('Beyond-2030 B2 — FCI / PAG Latent-Confounder Discovery & Active Experiment Designer', () => {
  afterEach(() => {
    delete process.env.BEYOND2030_FCI_CONFOUNDER;
  });

  it('detects latent confounders (A <-> B) in >=95% of confounded graphs and <=5% FP on clean chains', () => {
    const u = makeRng(2031);
    const randn = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());

    // 1. 100 simulated confounded graphs: X -> A <- U -> B <- Y (U hidden)
    let confoundedHits = 0;
    for (let r = 0; r < 100; r += 1) {
      const obs = Array.from({ length: 120 }, () => {
        const x = randn();
        const y = randn();
        const hiddenU = randn();
        const a = 0.75 * x + 0.75 * hiddenU + 0.25 * randn();
        const b = 0.75 * y + 0.75 * hiddenU + 0.25 * randn();
        return { x, a, b, y };
      });
      const rep = discoverConfoundedPag({ variables: ['x', 'a', 'b', 'y'], observations: obs });
      if (
        rep.confoundedPairs.some(([p, q]) => p === 'a' && q === 'b') &&
        rep.proposedExperiments.length >= 1
      ) {
        confoundedHits += 1;
      }
    }
    expect(confoundedHits).toBeGreaterThanOrEqual(95);

    // 2. 100 simulated unconfounded chains: X -> A -> B -> Y (0 latent confounders)
    let falseConfounded = 0;
    for (let r = 0; r < 100; r += 1) {
      const obs = Array.from({ length: 120 }, () => {
        const x = randn();
        const a = 0.75 * x + 0.4 * randn();
        const b = 0.75 * a + 0.4 * randn();
        const y = 0.75 * b + 0.4 * randn();
        return { x, a, b, y };
      });
      const rep = discoverConfoundedPag({ variables: ['x', 'a', 'b', 'y'], observations: obs });
      if (rep.confoundedPairs.length > 0) falseConfounded += 1;
    }
    expect(falseConfounded).toBeLessThanOrEqual(5);
  });

  it('enforces flag-off parity and payload validation', async () => {
    delete process.env.BEYOND2030_FCI_CONFOUNDER;
    const offRes = makeMockRes();
    expect(
      await handleBeyond2030FciRoutes(makeMockReq('POST', {}), offRes.res, 'fci-confounder')
    ).toBe(false);

    process.env.BEYOND2030_FCI_CONFOUNDER = 'on';
    const badRes = makeMockRes();
    expect(
      await handleBeyond2030FciRoutes(
        makeMockReq('POST', { variables: ['a', 'b'], observations: [] }),
        badRes.res,
        'fci-confounder'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okObs = Array.from({ length: 30 }, (_, i) => ({
      x: Math.sin(i),
      a: Math.sin(i) + Math.cos(i * 0.7),
      b: Math.cos(i * 0.7) + Math.sin(i * 1.3),
    }));
    const okRes = makeMockRes();
    expect(
      await handleBeyond2030FciRoutes(
        makeMockReq('POST', { variables: ['x', 'a', 'b'], observations: okObs }),
        okRes.res,
        'fci-confounder'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().success).toBe(true);
  });
});

import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePostFrontierSynthesisRoutes } from '../../../servers/api/routes/post-frontier-synthesis.js';
import { detectAvoidanceVoidsH2, type Point3D } from '../tda-voids-and-rehearsal.js';

function makeMockReq(method: string, body?: unknown, userId?: string): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = {
    'content-type': 'application/json',
    ...(userId ? { 'x-firebase-uid': userId } : {}),
  };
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

function makeRng(seedStart: number): () => number {
  let seed = seedStart >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
}

describe('Post-Frontier P5 — Null-Calibrated H0/H2 Avoidance-Cavity Detector', () => {
  afterEach(() => {
    delete process.env.POST_FRONTIER_FULL_SYNTHESIS;
  });

  it('bounds false-avoidance rate <= 5% on ordinary topics drawn from the visit cloud and detects >= 90% of planted voids', () => {
    const u = makeRng(2030);
    const randn = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());

    // 1. Ordinary topics drawn from same 3D Gaussian distribution as trajectory (200 runs, 4 topics each)
    let falseAvoidances = 0;
    for (let r = 0; r < 200; r += 1) {
      const traj: Point3D[] = Array.from({ length: 40 }, () => [randn(), randn(), randn()]);
      const topics = Array.from({ length: 4 }, (_, k) => ({
        topic: `ordinary_${k}`,
        centroid: [randn(), randn(), randn()] as Point3D,
      }));
      if (detectAvoidanceVoidsH2({ trajectory: traj, topics }).voidsDetected > 0) {
        falseAvoidances += 1;
      }
    }
    expect(falseAvoidances / 200).toBeLessThanOrEqual(0.05);

    // 2. Planted spherical avoidance voids around [0, 0, 0] with noise (100 runs) -> >= 90% detected
    let plantedHits = 0;
    for (let r = 0; r < 100; r += 1) {
      const shell: Point3D[] = Array.from({ length: 32 }, () => {
        const x = randn();
        const y = randn();
        const z = randn();
        const norm = Math.max(1e-6, Math.hypot(x, y, z));
        const rad = 1.6 + 0.15 * randn();
        return [(x / norm) * rad, (y / norm) * rad, (z / norm) * rad];
      });
      const res = detectAvoidanceVoidsH2({
        trajectory: shell,
        topics: [{ topic: 'cofounder_equity', centroid: [0, 0, 0] }],
      });
      if (res.topVoid?.topic === 'cofounder_equity') plantedHits += 1;
    }
    expect(plantedHits).toBeGreaterThanOrEqual(90);
  });

  it('enforces flag-off parity, verified auth, and strict payload validation', async () => {
    delete process.env.POST_FRONTIER_FULL_SYNTHESIS;
    const offRes = makeMockRes();
    expect(
      await handlePostFrontierSynthesisRoutes(
        makeMockReq('POST', {}, 'user-1'),
        offRes.res,
        '/api/ambient-mode/scm/post-frontier/avoidance-voids'
      )
    ).toBe(false);

    process.env.POST_FRONTIER_FULL_SYNTHESIS = 'on';
    const unauthRes = makeMockRes();
    expect(
      await handlePostFrontierSynthesisRoutes(
        makeMockReq('POST', {}),
        unauthRes.res,
        '/api/ambient-mode/scm/post-frontier/avoidance-voids'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handlePostFrontierSynthesisRoutes(
        makeMockReq('POST', { trajectory: [], topics: [] }, 'user-1'),
        badRes.res,
        '/api/ambient-mode/scm/post-frontier/avoidance-voids'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);
  });
});

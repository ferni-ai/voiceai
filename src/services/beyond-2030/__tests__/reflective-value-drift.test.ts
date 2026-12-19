import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handleBeyond2030ValueDriftRoutes } from '../../../servers/api/routes/beyond2030-value-drift.js';
import { evaluateReflectiveValueDrift } from '../reflective-value-drift.js';

function makeRng(seedStart: number): () => number {
  let seed = seedStart >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
}

function sampleMultinomial(probs: readonly number[], n: number, u: () => number): number[] {
  const counts = probs.map(() => 0);
  for (let i = 0; i < n; i += 1) {
    const r = u();
    let acc = 0;
    for (let k = 0; k < probs.length; k += 1) {
      acc += probs[k] ?? 0;
      if (r <= acc || k === probs.length - 1) {
        counts[k] = (counts[k] ?? 0) + 1;
        break;
      }
    }
  }
  return counts.map((c) => c / n);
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

describe('Beyond-2030 B5 — Rawlsian Reflective Equilibrium & Value-Drift Co-Evolution', () => {
  afterEach(() => {
    delete process.env.BEYOND2030_VALUE_DRIFT;
  });

  it('keeps stationary multinomial false-positive drift alerts <=5% and detects >=95% of priority inversions', () => {
    const u = makeRng(2035);
    const domains = ['health', 'family', 'career', 'creative'];
    const base = [0.25, 0.35, 0.25, 0.15];
    const stated = { health: 0.25, family: 0.35, career: 0.25, creative: 0.15 };

    // 1. 200 stationary quarters across N=25 and N=90 -> <=5% false alerts
    let falseAlarms = 0;
    for (let r = 0; r < 200; r += 1) {
      const n = r < 100 ? 25 : 90;
      const rev = sampleMultinomial(base, n, u);
      const ful = sampleMultinomial(base, n, u);
      const rep = evaluateReflectiveValueDrift({
        domains,
        statedWeights: stated,
        revealedTimeShares: {
          health: rev[0] ?? 0,
          family: rev[1] ?? 0,
          career: rev[2] ?? 0,
          creative: rev[3] ?? 0,
        },
        experiencedFulfillmentScores: {
          health: ful[0] ?? 0,
          family: ful[1] ?? 0,
          career: ful[2] ?? 0,
          creative: ful[3] ?? 0,
        },
        sampleCount: n,
      });
      if (rep.equilibriumState !== 'aligned') falseAlarms += 1;
    }
    expect(falseAlarms).toBeLessThanOrEqual(10);

    // 2. 100 schedule-hijack quarters (family drops 0.35 -> 0.05, career jumps 0.25 -> 0.55)
    let hijackHits = 0;
    const hijacked = [0.25, 0.05, 0.55, 0.15];
    for (let r = 0; r < 100; r += 1) {
      const rev = sampleMultinomial(hijacked, 60, u);
      const ful = sampleMultinomial(base, 60, u);
      const rep = evaluateReflectiveValueDrift({
        domains,
        statedWeights: stated,
        revealedTimeShares: {
          health: rev[0] ?? 0,
          family: rev[1] ?? 0,
          career: rev[2] ?? 0,
          creative: rev[3] ?? 0,
        },
        experiencedFulfillmentScores: {
          health: ful[0] ?? 0,
          family: ful[1] ?? 0,
          career: ful[2] ?? 0,
          creative: ful[3] ?? 0,
        },
        sampleCount: 60,
      });
      if (rep.equilibriumState === 'schedule_hijack' && rep.topUnderinvestedDomain === 'family') {
        hijackHits += 1;
      }
    }
    expect(hijackHits).toBeGreaterThanOrEqual(95);

    // 3. Authentic value evolution under independent noisy multinomial draws (2-sample null calibration)
    const evolvedDist = [0.25, 0.1, 0.15, 0.5];
    let evolvedHits = 0;
    let falseDoubleMisalignment = 0;
    for (let r = 0; r < 100; r += 1) {
      const rev = sampleMultinomial(evolvedDist, 60, u);
      const ful = sampleMultinomial(evolvedDist, 60, u);
      const rep = evaluateReflectiveValueDrift({
        domains,
        statedWeights: stated,
        revealedTimeShares: {
          health: rev[0] ?? 0,
          family: rev[1] ?? 0,
          career: rev[2] ?? 0,
          creative: rev[3] ?? 0,
        },
        experiencedFulfillmentScores: {
          health: ful[0] ?? 0,
          family: ful[1] ?? 0,
          career: ful[2] ?? 0,
          creative: ful[3] ?? 0,
        },
        sampleCount: 60,
      });
      expect(rep.twoSampleNullThresholdJsd).toBeGreaterThan(rep.nullThresholdJsd);
      if (rep.equilibriumState === 'authentic_value_evolution') evolvedHits += 1;
      if (rep.equilibriumState === 'double_misalignment') falseDoubleMisalignment += 1;
    }
    expect(evolvedHits).toBeGreaterThanOrEqual(95);
    expect(falseDoubleMisalignment).toBeLessThanOrEqual(5);

    // 4. Fulfillment drift: calendar stays anchored to stated values while lived fulfillment shifts
    const fulfillmentDrift = evaluateReflectiveValueDrift({
      domains,
      statedWeights: stated,
      revealedTimeShares: stated,
      experiencedFulfillmentScores: { health: 0.25, family: 0.05, career: 0.15, creative: 0.55 },
      sampleCount: 60,
    });
    expect(fulfillmentDrift.scheduleHijackDetected).toBe(false);
    expect(fulfillmentDrift.trueNorthShiftDetected).toBe(true);
    expect(fulfillmentDrift.fulfillmentAlignmentJsd).toBeGreaterThan(
      fulfillmentDrift.twoSampleNullThresholdJsd
    );
    expect(fulfillmentDrift.equilibriumState).toBe('fulfillment_drift');
    expect(fulfillmentDrift.reflectionPrompt).toMatch(/calendar time stayed anchored/i);
    expect(fulfillmentDrift.reflectionPrompt).not.toMatch(/Both your time and lived fulfillment/i);
  });

  it('enforces flag-off parity, payload bounds, and 200 OK route response', async () => {
    delete process.env.BEYOND2030_VALUE_DRIFT;
    const offRes = makeMockRes();
    expect(
      await handleBeyond2030ValueDriftRoutes(
        makeMockReq('POST', {}),
        offRes.res,
        '/api/ambient-mode/value-drift'
      )
    ).toBe(false);

    process.env.BEYOND2030_VALUE_DRIFT = 'on';
    const badRes = makeMockRes();
    expect(
      await handleBeyond2030ValueDriftRoutes(
        makeMockReq('POST', { domains: ['a'], sampleCount: 3 }),
        badRes.res,
        '/api/ambient-mode/value-drift'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleBeyond2030ValueDriftRoutes(
        makeMockReq('POST', {
          domains: ['health', 'work'],
          statedWeights: { health: 0.5, work: 0.5 },
          revealedTimeShares: { health: 0.5, work: 0.5 },
          experiencedFulfillmentScores: { health: 0.5, work: 0.5 },
          sampleCount: 40,
        }),
        okRes.res,
        '/api/ambient-mode/value-drift'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().report.equilibriumState).toBe('aligned');
  });
});

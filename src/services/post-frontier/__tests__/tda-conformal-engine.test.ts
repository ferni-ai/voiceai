import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePostFrontierTdaRoutes } from '../../../servers/api/routes/post-frontier-tda.js';
import {
  calibrateConformalInterval,
  detectLifeCyclesTda,
  type LifeTrajectoryPoint,
} from '../tda-conformal-engine.js';

function makeMockReq(method: string, body?: unknown, userId?: string): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = {
    'content-type': 'application/json',
    ...(userId ? { 'x-firebase-uid': userId } : {}),
  };
  process.nextTick(() => {
    if (body !== undefined) {
      req.emit('data', Buffer.from(JSON.stringify(body)));
    }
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
  const res = resObj as unknown as ServerResponse;
  return {
    res,
    status: () => statusCode,
    body: () => (rawBody ? JSON.parse(rawBody) : null),
  };
}

describe('Post-Frontier P2 — Persistent Homology (H1) & Adaptive Conformal Inference', () => {
  afterEach(() => {
    delete process.env.POST_FRONTIER_TDA_CONFORMAL;
  });

  it('detects a persistent H1 loop on circular burnout dynamics and zero loops on linear drift', () => {
    const circlePoints: LifeTrajectoryPoint[] = Array.from({ length: 12 }, (_, i) => {
      const theta = (2 * Math.PI * i) / 12;
      return {
        dayIndex: i * 2,
        energy: 0.5 + 0.4 * Math.cos(theta),
        stress: 0.5 + 0.4 * Math.sin(theta),
        sleepHours: 7 + 0.8 * Math.cos(theta),
        socialConnection: 0.5 + 0.3 * Math.cos(theta),
        workLoad: 0.5 + 0.4 * Math.sin(theta),
      };
    });

    const loopResult = detectLifeCyclesTda(circlePoints);
    expect(loopResult.cyclesDetected).toBeGreaterThanOrEqual(1);
    expect(loopResult.maxPersistence).toBeGreaterThan(0.5);
    expect(loopResult.dominantPeriodDays).toBeGreaterThanOrEqual(10);

    const linearPoints: LifeTrajectoryPoint[] = Array.from({ length: 12 }, (_, i) => ({
      dayIndex: i,
      energy: 0.2 + i * 0.05,
      stress: 0.8 - i * 0.05,
      sleepHours: 6 + i * 0.15,
      socialConnection: 0.3 + i * 0.04,
      workLoad: 0.7 - i * 0.04,
    }));

    const lineResult = detectLifeCyclesTda(linearPoints);
    expect(lineResult.cyclesDetected).toBe(0);
    expect(lineResult.maxPersistence).toBe(0);

    // Pure deterministic i.i.d. Gaussian noise (n=36) must report 0 persistent cycles
    let seed = 1337;
    const randn = () => {
      const nextU = () => {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
      };
      return Math.sqrt(-2 * Math.log(nextU())) * Math.cos(2 * Math.PI * nextU());
    };
    const noisePoints: LifeTrajectoryPoint[] = Array.from({ length: 36 }, (_, i) => ({
      dayIndex: i,
      energy: randn(),
      stress: randn(),
      sleepHours: 7 + randn(),
      socialConnection: randn(),
      workLoad: randn(),
    }));
    const noiseResult = detectLifeCyclesTda(noisePoints);
    expect(noiseResult.cyclesDetected).toBe(0);
  });

  it('widens Adaptive Conformal Inference interval and flags regime shifts under OOD shocks', () => {
    const steady = calibrateConformalInterval({
      pointForecast: 0.72,
      historicalResiduals: [0.05, -0.04, 0.06, -0.05, 0.04, -0.03, 0.05, -0.04, 0.06, -0.05],
      targetAlpha: 0.1,
    });
    expect(steady.regimeShiftDetected).toBe(false);
    expect(steady.calibrationTier).toBe('tight_high_confidence');
    expect(steady.halfWidth).toBeLessThan(0.15);

    // Stationary 60-point Gaussian series across 100 seeds keeps false-flag rate <= 4%
    let seed = 4242;
    const nextG = () => {
      const u = () => {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
      };
      return Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
    };
    let falseFlags = 0;
    for (let s = 0; s < 100; s += 1) {
      const stationary = Array.from({ length: 60 }, () => nextG() * 0.1);
      if (
        calibrateConformalInterval({ pointForecast: 0.5, historicalResiduals: stationary })
          .regimeShiftDetected
      ) {
        falseFlags += 1;
      }
    }
    expect(falseFlags).toBeLessThanOrEqual(4);

    const shifted = calibrateConformalInterval({
      pointForecast: 0.72,
      historicalResiduals: [0.04, 0.05, 0.03, 0.04, 0.05, 0.04, 0.45, 0.62, 0.58, 0.71, 0.85, 0.9],
      targetAlpha: 0.1,
      stepSizeGamma: 0.08,
    });
    expect(shifted.regimeShiftDetected).toBe(true);
    expect(shifted.calibrationTier).toBe('wide_regime_shift');
    expect(shifted.halfWidth).toBeGreaterThan(steady.halfWidth * 4);
    expect(shifted.adaptedAlpha).toBeLessThan(0.1);
  });

  it('enforces flag-off parity, verified auth, and strict payload validation', async () => {
    delete process.env.POST_FRONTIER_TDA_CONFORMAL;
    const offRes = makeMockRes();
    const handledOff = await handlePostFrontierTdaRoutes(
      makeMockReq('POST', {}, 'user-1'),
      offRes.res,
      '/wearables/post-frontier/life-cycles'
    );
    expect(handledOff).toBe(false);

    process.env.POST_FRONTIER_TDA_CONFORMAL = 'on';

    const unauthRes = makeMockRes();
    expect(
      await handlePostFrontierTdaRoutes(
        makeMockReq('POST', {}),
        unauthRes.res,
        '/wearables/post-frontier/conformal-interval'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handlePostFrontierTdaRoutes(
        makeMockReq('POST', { pointForecast: 'bad' }, 'user-1'),
        badRes.res,
        '/wearables/post-frontier/conformal-interval'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handlePostFrontierTdaRoutes(
        makeMockReq(
          'POST',
          {
            pointForecast: 0.65,
            historicalResiduals: [0.04, -0.05, 0.06, -0.04, 0.05, -0.03],
          },
          'user-1'
        ),
        okRes.res,
        '/wearables/post-frontier/conformal-interval'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({
      success: true,
      interval: { calibrationTier: 'tight_high_confidence' },
    });
  });
});

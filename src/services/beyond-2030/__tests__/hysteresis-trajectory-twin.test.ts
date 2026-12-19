import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handleBeyond2030HysteresisRoutes } from '../../../servers/api/routes/beyond2030-hysteresis.js';
import { simulateHysteresisTrajectoryTwin } from '../hysteresis-trajectory-twin.js';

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

describe('Beyond-2030 B1 — Multi-Year Hysteresis & Counterfactual Trajectory Twin', () => {
  afterEach(() => {
    delete process.env.BEYOND2030_HYSTERESIS_TWIN;
  });

  it('exhibits asymmetric hysteresis where early relief prevents cliff but identical late relief stays trapped', () => {
    const report = simulateHysteresisTrajectoryTwin({
      initial: {
        burnoutDebt: 0.48,
        relationalTrust: 0.78,
        skillCapital: 0.55,
        runwayMonths: 10,
        weeklyWorkload: 0.92,
        weeklyRecovery: 0.52,
      },
      horizonWeeks: 24,
      scenarios: [
        {
          id: 'early-friday-off',
          label: 'Take Fridays off starting week 2',
          startWeek: 2,
          workloadDelta: -0.22,
          recoveryDelta: 0.3,
          trustDelta: 0.2,
        },
        {
          id: 'late-friday-off',
          label: 'Same relief started too late (week 10)',
          startWeek: 10,
          workloadDelta: -0.22,
          recoveryDelta: 0.3,
          trustDelta: 0.2,
        },
      ],
    });

    expect(report.baseline.cliffEdgeWeek).not.toBeNull();
    expect(report.preventsBaselineCliff).toBe(true);
    expect(report.bestInflectionScenario?.id).toBe('early-friday-off');
    const early = report.scenarios.find((s) => s.id === 'early-friday-off');
    const late = report.scenarios.find((s) => s.id === 'late-friday-off');
    expect(early?.cliffEdgeWeek).toBeNull();
    expect(late?.cliffEdgeWeek).not.toBeNull();
    expect(early!.flourishingScore).toBeGreaterThan(late!.flourishingScore + 0.15);

    // Two-sided check: calm sustainable workload reports zero cliff edge
    const calm = simulateHysteresisTrajectoryTwin({
      initial: {
        burnoutDebt: 0.25,
        relationalTrust: 0.8,
        skillCapital: 0.6,
        runwayMonths: 12,
        weeklyWorkload: 0.55,
        weeklyRecovery: 0.75,
      },
      horizonWeeks: 24,
      scenarios: [],
    });
    expect(calm.baseline.cliffEdgeWeek).toBeNull();
    expect(calm.baseline.trappedWeeks).toBe(0);
  });

  it('enforces flag-off parity, verified auth, and strict payload validation', async () => {
    delete process.env.BEYOND2030_HYSTERESIS_TWIN;
    const offRes = makeMockRes();
    expect(
      await handleBeyond2030HysteresisRoutes(
        makeMockReq('POST', {}, 'u1'),
        offRes.res,
        '/api/ambient-mode/life-pareto/hysteresis-twin'
      )
    ).toBe(false);

    process.env.BEYOND2030_HYSTERESIS_TWIN = 'on';
    const unauth = makeMockRes();
    await handleBeyond2030HysteresisRoutes(
      makeMockReq('POST', {}),
      unauth.res,
      '/api/ambient-mode/life-pareto/hysteresis-twin'
    );
    expect(unauth.status()).toBe(401);

    const bad = makeMockRes();
    await handleBeyond2030HysteresisRoutes(
      makeMockReq('POST', { horizonWeeks: 12 }, 'u1'),
      bad.res,
      '/api/ambient-mode/life-pareto/hysteresis-twin'
    );
    expect(bad.status()).toBe(400);
  });
});

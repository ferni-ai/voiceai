import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateCircadianOscillator } from '../circadian-oscillator.js';

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async (_req: IncomingMessage, res: ServerResponse) => {
    if (_req.headers.authorization === 'Bearer valid-token') {
      return { userId: 'u-1' };
    }
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return null;
  }),
}));

import { handleBeyond2030CircadianRoutes } from '../../../servers/api/routes/beyond2030-circadian.js';

function makeMockReq(method: string, body?: unknown, authHeader?: string): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = {
    'content-type': 'application/json',
    ...(authHeader ? { authorization: authHeader } : {}),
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

describe('Beyond-2030 B4 — Borbely Two-Process Circadian & Ultradian Oscillator', () => {
  afterEach(() => {
    delete process.env.BEYOND2030_CIRCADIAN_OSCILLATOR;
  });

  it('advances phase with morning light, delays phase with late-night light, and suppresses readiness under sleep debt', () => {
    const baseline = evaluateCircadianOscillator({ wakeHour: 7, sleepDebtHours: 0 });
    const morningLight = evaluateCircadianOscillator({
      wakeHour: 7,
      sleepDebtHours: 0,
      lightExposure: { hour: 7.5, durationHours: 1, intensity01: 0.9 },
    });
    const lateNightLight = evaluateCircadianOscillator({
      wakeHour: 7,
      sleepDebtHours: 0,
      lightExposure: { hour: 23.5, durationHours: 1, intensity01: 0.9 },
    });
    const debtHeavy = evaluateCircadianOscillator({ wakeHour: 7, sleepDebtHours: 5 });

    expect(baseline.cognitiveReadiness).toBe('high_stakes_ready');
    expect(morningLight.phaseShiftHours).toBeLessThan(-0.7);
    expect(morningLight.shiftedCbtMinHour).toBeLessThan(baseline.shiftedCbtMinHour);
    expect(lateNightLight.phaseShiftHours).toBeGreaterThan(0.7);
    expect(lateNightLight.shiftedCbtMinHour).toBeGreaterThan(baseline.shiftedCbtMinHour);

    expect(debtHeavy.cognitiveReadiness).toBe('recovery_priority');
    expect(debtHeavy.meanWakingAlertness).toBeLessThan(baseline.meanWakingAlertness - 0.08);
    expect(debtHeavy.peakNegotiationWindow.alertness).toBeLessThan(
      baseline.peakNegotiationWindow.alertness
    );
    expect(baseline.timeline).toHaveLength(32);
  });

  it('enforces flag-off parity, authentication, payload bounds, and 200 OK route response', async () => {
    delete process.env.BEYOND2030_CIRCADIAN_OSCILLATOR;
    const offRes = makeMockRes();
    expect(
      await handleBeyond2030CircadianRoutes(
        makeMockReq('POST', { wakeHour: 7, sleepDebtHours: 0 }, 'Bearer valid-token'),
        offRes.res,
        '/api/twin/circadian-oscillator'
      )
    ).toBe(false);

    process.env.BEYOND2030_CIRCADIAN_OSCILLATOR = 'on';
    const unauthRes = makeMockRes();
    expect(
      await handleBeyond2030CircadianRoutes(
        makeMockReq('POST', { wakeHour: 7, sleepDebtHours: 0 }),
        unauthRes.res,
        '/api/twin/circadian-oscillator'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handleBeyond2030CircadianRoutes(
        makeMockReq('POST', { wakeHour: 29, sleepDebtHours: -1 }, 'Bearer valid-token'),
        badRes.res,
        '/api/twin/circadian-oscillator'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleBeyond2030CircadianRoutes(
        makeMockReq('POST', { wakeHour: 7, sleepDebtHours: 1 }, 'Bearer valid-token'),
        okRes.res,
        '/api/twin/circadian-oscillator'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().report.cognitiveReadiness).toBe('high_stakes_ready');
  });
});

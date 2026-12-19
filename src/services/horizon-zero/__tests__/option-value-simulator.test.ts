import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateOptionValueDecision } from '../option-value-simulator.js';

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.authorization === 'Bearer valid') return { userId: 'u-1' };
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return null;
  }),
}));

import { handleHorizon0OptionValueRoutes } from '../../../servers/api/routes/horizon0-option-value.js';

function makeMockReq(method: string, body?: unknown, auth?: string): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) };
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

describe('Horizon-Zero H4 — Real-Options & Reversibility Decision Evaluator', () => {
  afterEach(() => {
    delete process.env.HORIZON0_OPTION_VALUE;
  });

  it('distinguishes one-way doors (probe_and_wait), two-way doors (commit_now), and negative-EV declines', () => {
    const oneWay = evaluateOptionValueDecision({
      expectedCommitValue: 2,
      uncertaintyStd: 12,
      reversalCost: 30,
      delayOpportunityCost: 0.8,
      infoReductionFraction: 0.8,
    });
    expect(oneWay.doorType).toBe('one_way_door');
    expect(oneWay.recommendedAction).toBe('probe_and_wait');
    expect(oneWay.netOptionValueOfWaiting).toBeGreaterThan(1.5);

    const twoWay = evaluateOptionValueDecision({
      expectedCommitValue: 2,
      uncertaintyStd: 12,
      reversalCost: 0,
      delayOpportunityCost: 0.8,
      infoReductionFraction: 0.8,
    });
    expect(twoWay.doorType).toBe('two_way_door');
    expect(twoWay.recommendedAction).toBe('commit_now');
    expect(twoWay.evCommitNow).toBeGreaterThan(oneWay.evCommitNow);

    const decline = evaluateOptionValueDecision({
      expectedCommitValue: -8,
      uncertaintyStd: 2,
      reversalCost: 10,
      delayOpportunityCost: 1,
      infoReductionFraction: 0.5,
    });
    expect(decline.recommendedAction).toBe('decline');
  });

  it('enforces flag-off parity, auth, payload bounds, and 200 OK route response', async () => {
    const valid = {
      expectedCommitValue: 2,
      uncertaintyStd: 10,
      reversalCost: 25,
      delayOpportunityCost: 0.5,
      infoReductionFraction: 0.75,
    };
    delete process.env.HORIZON0_OPTION_VALUE;
    const offRes = makeMockRes();
    expect(
      await handleHorizon0OptionValueRoutes(
        makeMockReq('POST', valid, 'Bearer valid'),
        offRes.res,
        '/plaid/horizon0/option-value'
      )
    ).toBe(false);

    process.env.HORIZON0_OPTION_VALUE = 'on';
    const unauthRes = makeMockRes();
    expect(
      await handleHorizon0OptionValueRoutes(
        makeMockReq('POST', valid),
        unauthRes.res,
        '/plaid/horizon0/option-value'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handleHorizon0OptionValueRoutes(
        makeMockReq('POST', { ...valid, infoReductionFraction: 2 }, 'Bearer valid'),
        badRes.res,
        '/plaid/horizon0/option-value'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleHorizon0OptionValueRoutes(
        makeMockReq('POST', valid, 'Bearer valid'),
        okRes.res,
        '/plaid/horizon0/option-value'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().report.recommendedAction).toBe('probe_and_wait');
  });
});

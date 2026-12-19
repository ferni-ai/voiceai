import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateReversibilityActionGate } from '../reversibility-action-gate.js';

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.authorization === 'Bearer valid') return { userId: 'u-1' };
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return null;
  }),
}));

import { handleHorizon0ReversibilityGateRoutes } from '../../../servers/api/routes/horizon0-reversibility-gate.js';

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

describe('Horizon-Zero H6 — Formal Reversibility Calculus & Counterfactual Action Gate', () => {
  afterEach(() => {
    delete process.env.HORIZON0_REVERSIBILITY_GATE;
  });

  it('separates reversible internal errands, external messages, high-stakes actions, and safetyHold', () => {
    const reversible = evaluateReversibilityActionGate({
      actionClass: 'reminder_schedule',
      hasCompensatingUndo: true,
      externalRecipientsCount: 0,
      financialExposureUsd: 0,
      socialStakes01: 0.05,
      intentConfidence01: 0.94,
      historicalActionBrier: 0.06,
      worstCaseMisreadingRisk01: 0.05,
    });
    expect(reversible.decision).toBe('auto_execute_with_undo');
    expect(reversible.requiresUndoReceipt).toBe(true);

    const outbound = evaluateReversibilityActionGate({
      actionClass: 'outbound_message',
      hasCompensatingUndo: false,
      externalRecipientsCount: 1,
      financialExposureUsd: 0,
      socialStakes01: 0.5,
      intentConfidence01: 0.9,
      historicalActionBrier: 0.08,
      worstCaseMisreadingRisk01: 0.3,
    });
    expect(outbound.decision).toBe('voice_confirm_5s');
    expect(outbound.requiresCounterfactualDryRun).toBe(true);

    const highStakes = evaluateReversibilityActionGate({
      actionClass: 'financial_transfer',
      hasCompensatingUndo: false,
      externalRecipientsCount: 1,
      financialExposureUsd: 2500,
      socialStakes01: 0.6,
      intentConfidence01: 0.85,
      historicalActionBrier: 0.12,
      worstCaseMisreadingRisk01: 0.4,
    });
    expect(highStakes.decision).toBe('require_explicit_approval');
    expect(highStakes.requiresCounterfactualDryRun).toBe(true);

    const held = evaluateReversibilityActionGate({
      actionClass: 'internal_note',
      hasCompensatingUndo: true,
      externalRecipientsCount: 0,
      financialExposureUsd: 0,
      socialStakes01: 0,
      intentConfidence01: 0.99,
      historicalActionBrier: 0.02,
      worstCaseMisreadingRisk01: 0,
      safetyHold: true,
    });
    expect(held.decision).toBe('block_safety_hold');
    expect(held.safetySuppressed).toBe(true);
  });

  it('enforces flag-off parity, auth, enum/bounds validation, and 200 OK route response', async () => {
    const valid = {
      actionClass: 'outbound_message',
      hasCompensatingUndo: false,
      externalRecipientsCount: 1,
      financialExposureUsd: 0,
      socialStakes01: 0.4,
      intentConfidence01: 0.9,
      historicalActionBrier: 0.08,
      worstCaseMisreadingRisk01: 0.2,
    };
    delete process.env.HORIZON0_REVERSIBILITY_GATE;
    const offRes = makeMockRes();
    expect(
      await handleHorizon0ReversibilityGateRoutes(
        makeMockReq('POST', valid, 'Bearer valid'),
        offRes.res,
        '/auth/horizon0/reversibility-gate'
      )
    ).toBe(false);

    process.env.HORIZON0_REVERSIBILITY_GATE = 'on';
    const unauthRes = makeMockRes();
    expect(
      await handleHorizon0ReversibilityGateRoutes(
        makeMockReq('POST', valid),
        unauthRes.res,
        '/auth/horizon0/reversibility-gate'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handleHorizon0ReversibilityGateRoutes(
        makeMockReq('POST', { ...valid, actionClass: 'arbitrary_exec' }, 'Bearer valid'),
        badRes.res,
        '/auth/horizon0/reversibility-gate'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleHorizon0ReversibilityGateRoutes(
        makeMockReq('POST', valid, 'Bearer valid'),
        okRes.res,
        '/auth/horizon0/reversibility-gate'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().report.decision).toBe('voice_confirm_5s');
  });
});

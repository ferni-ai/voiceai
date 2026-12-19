import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditPredictionContracts } from '../prediction-contracts.js';

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.authorization === 'Bearer valid') return { userId: 'u-1' };
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return null;
  }),
}));

import { handleHorizon0PredictionContractsRoutes } from '../../../servers/api/routes/horizon0-prediction-contracts.js';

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

describe('Horizon-Zero H2 — Closed-Loop Self-Auditing Prediction Contracts', () => {
  afterEach(() => {
    delete process.env.HORIZON0_PREDICTION_CONTRACTS;
  });

  it('grades calibrated vs overconfident domains, flags owned misses, and partitions due/pending contracts', () => {
    const report = auditPredictionContracts({
      nowIso: '2026-12-19T12:00:00Z',
      contracts: [
        // Well-calibrated sleep domain
        {
          id: 's1',
          domain: 'sleep',
          predictedProb: 0.85,
          expectedDelta: 0.3,
          verifyAtIso: '2026-12-01T00:00:00Z',
          realizedOutcome: 1,
          realizedDelta: 0.28,
        },
        {
          id: 's2',
          domain: 'sleep',
          predictedProb: 0.85,
          expectedDelta: 0.3,
          verifyAtIso: '2026-12-05T00:00:00Z',
          realizedOutcome: 1,
          realizedDelta: 0.32,
        },
        {
          id: 's3',
          domain: 'sleep',
          predictedProb: 0.15,
          expectedDelta: -0.1,
          verifyAtIso: '2026-12-08T00:00:00Z',
          realizedOutcome: 0,
          realizedDelta: -0.05,
        },
        // Overconfident focus domain
        {
          id: 'f1',
          domain: 'focus',
          predictedProb: 0.88,
          expectedDelta: 0.4,
          verifyAtIso: '2026-12-02T00:00:00Z',
          realizedOutcome: 0,
          realizedDelta: -0.1,
        },
        {
          id: 'f2',
          domain: 'focus',
          predictedProb: 0.82,
          expectedDelta: 0.4,
          verifyAtIso: '2026-12-06T00:00:00Z',
          realizedOutcome: 0,
          realizedDelta: -0.05,
        },
        {
          id: 'f3',
          domain: 'focus',
          predictedProb: 0.8,
          expectedDelta: 0.3,
          verifyAtIso: '2026-12-10T00:00:00Z',
          realizedOutcome: 0,
          realizedDelta: 0.0,
        },
        // Due and pending unverified contracts
        {
          id: 'due1',
          domain: 'sleep',
          predictedProb: 0.7,
          expectedDelta: 0.2,
          verifyAtIso: '2026-12-18T00:00:00Z',
        },
        {
          id: 'pend1',
          domain: 'sleep',
          predictedProb: 0.7,
          expectedDelta: 0.2,
          verifyAtIso: '2026-12-25T00:00:00Z',
        },
      ],
    });

    expect(report.verifiedCount).toBe(6);
    expect(report.dueForVerificationIds).toEqual(['due1']);
    expect(report.pendingIds).toEqual(['pend1']);
    expect(report.ownedMisses).toHaveLength(3);

    const sleepDom = report.domainSummaries.find((d) => d.domain === 'sleep');
    const focusDom = report.domainSummaries.find((d) => d.domain === 'focus');
    expect(sleepDom?.brierScore ?? 1).toBeLessThan(0.05);
    expect(sleepDom?.recommendedConfidenceCap ?? 0).toBeGreaterThanOrEqual(0.85);
    expect(focusDom?.brierScore ?? 0).toBeGreaterThan(0.6);
    expect(focusDom?.overconfidenceBias ?? 0).toBeGreaterThan(0.75);
    expect(focusDom?.recommendedConfidenceCap ?? 1).toBeLessThanOrEqual(0.5);
  });

  it('enforces flag-off parity, auth, strict ISO validation, and 200 OK route response', async () => {
    delete process.env.HORIZON0_PREDICTION_CONTRACTS;
    const offRes = makeMockRes();
    expect(
      await handleHorizon0PredictionContractsRoutes(
        makeMockReq('POST', {}, 'Bearer valid'),
        offRes.res,
        '/api/frontier/coaching/prediction-contracts'
      )
    ).toBe(false);

    process.env.HORIZON0_PREDICTION_CONTRACTS = 'on';
    const unauthRes = makeMockRes();
    expect(
      await handleHorizon0PredictionContractsRoutes(
        makeMockReq('POST', {}),
        unauthRes.res,
        '/api/frontier/coaching/prediction-contracts'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handleHorizon0PredictionContractsRoutes(
        makeMockReq('POST', { nowIso: 'not-a-date', contracts: [] }, 'Bearer valid'),
        badRes.res,
        '/api/frontier/coaching/prediction-contracts'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleHorizon0PredictionContractsRoutes(
        makeMockReq(
          'POST',
          {
            nowIso: '2026-12-19T12:00:00Z',
            contracts: [
              {
                id: 'c1',
                domain: 'sleep',
                predictedProb: 0.8,
                expectedDelta: 0.2,
                verifyAtIso: '2026-12-10T00:00:00Z',
                realizedOutcome: 1,
              },
            ],
          },
          'Bearer valid'
        ),
        okRes.res,
        '/api/frontier/coaching/prediction-contracts'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().report.verifiedCount).toBe(1);
  });
});

import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePostFrontierProofRoutes } from '../../../servers/api/routes/post-frontier-proof.js';
import { runPostFrontierProofSuite } from '../post-frontier-proof-suite.js';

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

describe('Post-Frontier P6 — Quantitative 7-Pillar Post-Frontier Proof Suite', () => {
  afterEach(() => {
    delete process.env.POST_FRONTIER_PROOF_SUITE;
  });

  it('proves all 7 post-frontier pillars quantitatively beat 2026-2027 baselines', () => {
    const report = runPostFrontierProofSuite(2028);
    expect(report.totalPillars).toBe(7);
    expect(report.passedCount).toBe(7);
    expect(report.allSevenProven).toBe(true);
    for (const proof of report.proofs) {
      expect(proof.passed).toBe(true);
      expect(proof.improvementPct).toBeGreaterThan(25);
    }
  });

  it('enforces flag-off parity, payload validation, and deterministic HTTP output', async () => {
    delete process.env.POST_FRONTIER_PROOF_SUITE;
    const offRes = makeMockRes();
    expect(
      await handlePostFrontierProofRoutes(
        makeMockReq('POST', {}),
        offRes.res,
        '/api/intelligent-routing/frontier-evals/post-frontier-proof'
      )
    ).toBe(false);

    process.env.POST_FRONTIER_PROOF_SUITE = 'on';

    const badRes = makeMockRes();
    expect(
      await handlePostFrontierProofRoutes(
        makeMockReq('POST', { seed: 'invalid' }),
        badRes.res,
        '/api/intelligent-routing/frontier-evals/post-frontier-proof'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handlePostFrontierProofRoutes(
        makeMockReq('POST', { seed: 2028 }),
        okRes.res,
        '/api/intelligent-routing/frontier-evals/post-frontier-proof'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({
      success: true,
      report: { allSevenProven: true, passedCount: 7, totalPillars: 7 },
    });
  });
});

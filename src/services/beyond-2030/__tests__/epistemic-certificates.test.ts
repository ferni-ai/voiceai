import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handleBeyond2030CertificateRoutes } from '../../../servers/api/routes/beyond2030-certificates.js';
import {
  issueEpistemicCertificate,
  type HistoricalAdviceOutcome,
} from '../epistemic-certificates.js';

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

describe('Beyond-2030 B6 — Proof-Carrying Advice Epistemic Certificates & Brier Self-Audit', () => {
  afterEach(() => {
    delete process.env.BEYOND2030_EPISTEMIC_CERTIFICATES;
  });

  it('certifies calibrated causal advice while strictly capping confounded, ungrounded, and poorly calibrated claims', () => {
    const calibratedHistory: HistoricalAdviceOutcome[] = [
      ...Array.from({ length: 18 }, () => ({ predictedProb: 0.9, realizedOutcome: 1 as const })),
      ...Array.from({ length: 2 }, () => ({ predictedProb: 0.9, realizedOutcome: 0 as const })),
      ...Array.from({ length: 18 }, () => ({ predictedProb: 0.1, realizedOutcome: 0 as const })),
      ...Array.from({ length: 2 }, () => ({ predictedProb: 0.1, realizedOutcome: 1 as const })),
    ];

    const verified = issueEpistemicCertificate({
      domain: 'sleep',
      rawConfidence: 0.88,
      causalTier: 'identified_do',
      evidenceSpanIds: ['span:2026-12-01', 'span:2026-12-10'],
      historicalPredictions: calibratedHistory,
      conformalBand: { lower: 0.4, upper: 1.2, coverageTarget: 0.9 },
    });
    expect(verified.auditStatus).toBe('verified_calibrated');
    expect(verified.certifiedConfidence).toBe(0.88);
    expect(verified.rollingBrierScore).toBeLessThan(0.1);
    expect(verified.expectedCalibrationError).toBeLessThan(0.01);

    const confounded = issueEpistemicCertificate({
      domain: 'sleep',
      rawConfidence: 0.95,
      causalTier: 'confounded_pag',
      evidenceSpanIds: ['span:2026-12-01'],
      historicalPredictions: calibratedHistory,
    });
    expect(confounded.auditStatus).toBe('capped_causal_tier');
    expect(confounded.certifiedConfidence).toBeLessThanOrEqual(0.65);

    const correlational = issueEpistemicCertificate({
      domain: 'career',
      rawConfidence: 0.92,
      causalTier: 'correlational_only',
      evidenceSpanIds: ['span:2026-12-02'],
      historicalPredictions: calibratedHistory,
    });
    expect(correlational.certifiedConfidence).toBeLessThanOrEqual(0.65);

    const ungrounded = issueEpistemicCertificate({
      domain: 'finance',
      rawConfidence: 0.9,
      causalTier: 'identified_do',
      evidenceSpanIds: [],
      historicalPredictions: calibratedHistory,
    });
    expect(ungrounded.effectiveCausalTier).toBe('ungrounded');
    expect(ungrounded.auditStatus).toBe('ungrounded_hypothesis');
    expect(ungrounded.certifiedConfidence).toBeLessThanOrEqual(0.35);

    const overconfidentBadHistory: HistoricalAdviceOutcome[] = [
      ...Array.from({ length: 8 }, () => ({ predictedProb: 0.9, realizedOutcome: 1 as const })),
      ...Array.from({ length: 12 }, () => ({ predictedProb: 0.9, realizedOutcome: 0 as const })),
    ];
    const brierCapped = issueEpistemicCertificate({
      domain: 'finance',
      rawConfidence: 0.85,
      causalTier: 'identified_do',
      evidenceSpanIds: ['span:2026-12-05'],
      historicalPredictions: overconfidentBadHistory,
    });
    expect(brierCapped.auditStatus).toBe('capped_historical_brier');
    expect(brierCapped.certifiedConfidence).toBeLessThanOrEqual(0.55);
    expect(brierCapped.rollingBrierScore).toBeGreaterThan(0.4);
  });

  it('enforces flag-off parity, payload validation, and 200 OK route certificate', async () => {
    delete process.env.BEYOND2030_EPISTEMIC_CERTIFICATES;
    const offRes = makeMockRes();
    expect(
      await handleBeyond2030CertificateRoutes(
        makeMockReq('POST', {}),
        offRes.res,
        '/api/vibe/epistemic-certificate'
      )
    ).toBe(false);

    process.env.BEYOND2030_EPISTEMIC_CERTIFICATES = 'on';
    const badRes = makeMockRes();
    expect(
      await handleBeyond2030CertificateRoutes(
        makeMockReq('POST', { domain: 'sleep', rawConfidence: 2, causalTier: 'bogus' }),
        badRes.res,
        '/api/vibe/epistemic-certificate'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleBeyond2030CertificateRoutes(
        makeMockReq('POST', {
          domain: 'sleep',
          rawConfidence: 0.9,
          causalTier: 'correlational_only',
          evidenceSpanIds: ['span:1'],
          historicalPredictions: [],
        }),
        okRes.res,
        '/api/vibe/epistemic-certificate'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().certificate.certifiedConfidence).toBeLessThanOrEqual(0.65);
  });
});

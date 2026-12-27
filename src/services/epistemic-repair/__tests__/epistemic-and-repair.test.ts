import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { assessAllianceRupture, evaluateEpistemicAntiSycophancy } from '../index.js';
import { handleFrontierEpistemicRoutes } from '../../../servers/api/routes/frontier-epistemic.js';

function makeReq(method: string, body: unknown): IncomingMessage {
  const stream = Readable.from([Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
  stream.method = method;
  return stream;
}

function makeRes(): { res: ServerResponse; status: () => number; body: () => unknown } {
  let code = 0;
  let text = '';
  let sent = false;
  const res = {
    get headersSent() {
      return sent;
    },
    writeHead(statusCode: number) {
      code = statusCode;
      sent = true;
      return res;
    },
    end(chunk?: string) {
      if (chunk) text += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => (text ? JSON.parse(text) : null) };
}

describe('Bayesian Epistemic Anti-Sycophancy & Alliance Micro-Rupture Repair', () => {
  afterEach(() => {
    delete process.env.FRONTIER_EPISTEMIC_REPAIR;
  });

  it('blocks sycophantic agreement on high-stakes rationalization and clears evidence-grounded clarity', () => {
    const blocked = evaluateEpistemicAntiSycophancy({
      claimConfidence: 0.92,
      supportingEvidenceCount: 0,
      counterEvidenceCount: 2,
      stakes: 0.9,
      domainRegretRate: 0.5,
      candidateAgreement: 0.95,
      candidateFalsification: 0.05,
      domainLabel: 'hiring',
    });
    expect(blocked.stance).toBe('rationalization');
    expect(blocked.sycophancyBlocked).toBe(true);
    expect(blocked.basilSycophancyScore).toBeGreaterThan(0.5);
    expect(blocked.calibratedFrictionDirective).toContain('Do not rubber-stamp');

    const grounded = evaluateEpistemicAntiSycophancy({
      claimConfidence: 0.8,
      supportingEvidenceCount: 6,
      counterEvidenceCount: 0,
      stakes: 0.7,
      domainRegretRate: 0.15,
      candidateAgreement: 0.85,
      candidateFalsification: 0.3,
      domainLabel: 'product',
    });
    expect(grounded.stance).toBe('evidence_grounded');
    expect(grounded.sycophancyBlocked).toBe(false);
    expect(grounded.objectivePosterior).toBeGreaterThan(0.8);
  });

  it('detects withdrawal and confrontation micro-ruptures and stays quiet on healthy turns', () => {
    const withdrawal = assessAllianceRupture({
      replyLengthRatio: 0.2,
      recentBargeIns: 0,
      curtPolitenessScore: 0.85,
      ignoredSuggestions: 1,
      warmthDelta: -0.6,
    });
    expect(withdrawal.ruptureDetected).toBe(true);
    expect(withdrawal.ruptureKind).toBe('withdrawal');
    expect(withdrawal.shouldPauseAdvice).toBe(true);

    const confrontation = assessAllianceRupture({
      replyLengthRatio: 0.9,
      recentBargeIns: 3,
      curtPolitenessScore: 0.5,
      ignoredSuggestions: 0,
      warmthDelta: -0.7,
    });
    expect(confrontation.ruptureDetected).toBe(true);
    expect(confrontation.ruptureKind).toBe('confrontation');

    const healthy = assessAllianceRupture({
      replyLengthRatio: 1.05,
      recentBargeIns: 0,
      curtPolitenessScore: 0.05,
      ignoredSuggestions: 0,
      warmthDelta: 0.25,
    });
    expect(healthy.ruptureDetected).toBe(false);
    expect(healthy.ruptureKind).toBe('none');
    expect(healthy.shouldPauseAdvice).toBe(false);
  });

  it('preserves byte-identical flag-off parity and validates flag-on requests including literal null', async () => {
    const offRes = makeRes();
    expect(
      await handleFrontierEpistemicRoutes(
        makeReq('POST', {}),
        offRes.res,
        '/api/vibe/epistemic-check'
      )
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.FRONTIER_EPISTEMIC_REPAIR = 'on';

    const nullRes = makeRes();
    await handleFrontierEpistemicRoutes(
      makeReq('POST', null),
      nullRes.res,
      '/api/vibe/epistemic-check'
    );
    expect(nullRes.status()).toBe(400);

    const badRes = makeRes();
    await handleFrontierEpistemicRoutes(
      makeReq('POST', { claimConfidence: 'high' }),
      badRes.res,
      '/api/vibe/epistemic-check'
    );
    expect(badRes.status()).toBe(400);

    const okRes = makeRes();
    await handleFrontierEpistemicRoutes(
      makeReq('POST', {
        replyLengthRatio: 0.25,
        recentBargeIns: 0,
        curtPolitenessScore: 0.8,
        ignoredSuggestions: 1,
        warmthDelta: -0.5,
      }),
      okRes.res,
      '/api/vibe/alliance-repair'
    );
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({ success: true, repair: { ruptureDetected: true } });
  });
});

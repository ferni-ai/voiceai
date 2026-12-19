import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handleBeyond2030MediationRoutes } from '../../../servers/api/routes/beyond2030-mediation.js';
import { solveMediatedBargaining } from '../mediated-bargaining.js';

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

describe('Beyond-2030 B3 — Bilateral Nash & Kalai-Smorodinsky Mediated Bargaining', () => {
  afterEach(() => {
    delete process.env.BEYOND2030_MEDIATED_BARGAINING;
  });

  it('finds Pareto-optimal integrative win-win proposal and omits raw weights/BATNA from response', () => {
    const report = solveMediatedBargaining({
      issues: ['morning_focus', 'evening_family'],
      partyA: {
        reservationUtility: 0.4123,
        issueWeights: { morning_focus: 0.8765, evening_family: 0.1235 },
      },
      partyB: {
        reservationUtility: 0.4277,
        issueWeights: { morning_focus: 0.1414, evening_family: 0.8586 },
      },
      candidates: [
        {
          id: 'split_50_50',
          partyAScores: { morning_focus: 0.5, evening_family: 0.5 },
          partyBScores: { morning_focus: 0.5, evening_family: 0.5 },
        },
        {
          id: 'integrative_trade',
          partyAScores: { morning_focus: 0.95, evening_family: 0.15 },
          partyBScores: { morning_focus: 0.15, evening_family: 0.95 },
        },
        {
          id: 'lopsided_a',
          partyAScores: { morning_focus: 1.0, evening_family: 0.9 },
          partyBScores: { morning_focus: 0.05, evening_family: 0.2 },
        },
      ],
    });

    expect(report.zopaExists).toBe(true);
    expect(report.zopaCount).toBe(2);
    expect(report.paretoCount).toBe(1);
    expect(report.paretoProposalIds).toEqual(['integrative_trade']);
    expect(report.nashProposalId).toBe('integrative_trade');
    expect(report.kalaiSmorodinskyProposalId).toBe('integrative_trade');
    expect(report.recommendedProposalId).toBe('integrative_trade');
    expect(report.fairnessBalanceScore).toBeGreaterThan(0.95);

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('0.8765');
    expect(serialized).not.toContain('0.4123');
    expect(serialized).not.toContain('0.8586');
    expect(serialized).not.toContain('0.4277');
  });

  it('distinguishes Nash vs Kalai-Smorodinsky on asymmetric utopia frontier', () => {
    const rep = solveMediatedBargaining({
      issues: ['value'],
      partyA: { reservationUtility: 0.0, issueWeights: { value: 1 } },
      partyB: { reservationUtility: 0.0, issueWeights: { value: 1 } },
      candidates: [
        { id: 'extreme_a', partyAScores: { value: 1.0 }, partyBScores: { value: 0.1 } },
        { id: 'nash_peak', partyAScores: { value: 0.9 }, partyBScores: { value: 0.45 } },
        { id: 'ks_balanced', partyAScores: { value: 0.65 }, partyBScores: { value: 0.62 } },
        { id: 'extreme_b', partyAScores: { value: 0.2 }, partyBScores: { value: 0.9 } },
      ],
    });
    expect(rep.paretoProposalIds).toEqual(['extreme_a', 'nash_peak', 'ks_balanced', 'extreme_b']);
    expect(rep.nashProposalId).toBe('nash_peak');
    expect(rep.kalaiSmorodinskyProposalId).toBe('ks_balanced');
    expect(rep.recommendedProposalId).toBe('ks_balanced');
  });

  it('returns zopaExists=false when reservation utilities are disjoint and picks exact 50/50 when symmetric', () => {
    const noDeal = solveMediatedBargaining({
      issues: ['budget'],
      partyA: { reservationUtility: 0.7, issueWeights: { budget: 1 } },
      partyB: { reservationUtility: 0.7, issueWeights: { budget: 1 } },
      candidates: [
        { id: 'c1', partyAScores: { budget: 0.5 }, partyBScores: { budget: 0.5 } },
        { id: 'c2', partyAScores: { budget: 0.8 }, partyBScores: { budget: 0.2 } },
      ],
    });
    expect(noDeal.zopaExists).toBe(false);
    expect(noDeal.recommendedProposalId).toBeNull();
    expect(noDeal.fairnessBalanceScore).toBe(0);

    const symmetric = solveMediatedBargaining({
      issues: ['budget'],
      partyA: { reservationUtility: 0.2, issueWeights: { budget: 1 } },
      partyB: { reservationUtility: 0.2, issueWeights: { budget: 1 } },
      candidates: [
        { id: 'a_heavy', partyAScores: { budget: 0.75 }, partyBScores: { budget: 0.25 } },
        { id: 'fair_half', partyAScores: { budget: 0.5 }, partyBScores: { budget: 0.5 } },
        { id: 'b_heavy', partyAScores: { budget: 0.25 }, partyBScores: { budget: 0.75 } },
      ],
    });
    expect(symmetric.zopaExists).toBe(true);
    expect(symmetric.recommendedProposalId).toBe('fair_half');
    expect(symmetric.nashProposalId).toBe('fair_half');
    expect(symmetric.fairnessBalanceScore).toBe(1);
  });

  it('enforces flag-off parity, payload bounds, and 200 OK mediation route', async () => {
    delete process.env.BEYOND2030_MEDIATED_BARGAINING;
    const offRes = makeMockRes();
    expect(
      await handleBeyond2030MediationRoutes(
        makeMockReq('POST', {}),
        offRes.res,
        'mediated-bargaining'
      )
    ).toBe(false);

    process.env.BEYOND2030_MEDIATED_BARGAINING = 'on';
    const badRes = makeMockRes();
    expect(
      await handleBeyond2030MediationRoutes(
        makeMockReq('POST', { issues: ['a', 'a'], partyA: {}, partyB: {}, candidates: [] }),
        badRes.res,
        'mediated-bargaining'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleBeyond2030MediationRoutes(
        makeMockReq('POST', {
          issues: ['time'],
          partyA: { reservationUtility: 0.2, issueWeights: { time: 1 } },
          partyB: { reservationUtility: 0.2, issueWeights: { time: 1 } },
          candidates: [{ id: 'opt1', partyAScores: { time: 0.6 }, partyBScores: { time: 0.6 } }],
        }),
        okRes.res,
        'mediated-bargaining'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().report.recommendedProposalId).toBe('opt1');
  });
});

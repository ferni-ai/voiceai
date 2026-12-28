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

describe('Post-Frontier P6 — Live 7-Engine Production Quantitative Proof Suite', () => {
  afterEach(() => {
    delete process.env.POST_FRONTIER_PROOF_SUITE;
  });

  it('proves all 7 real production engines beat honest baselines on seeded held-out sets', () => {
    const report = runPostFrontierProofSuite(2028);
    expect(report.totalPillars).toBe(7);
    expect(report.passedCount).toBe(7);
    expect(report.allSevenProven).toBe(true);
    for (const proof of report.proofs) {
      expect(proof.passed).toBe(true);
      expect(proof.improvementPct).toBeGreaterThan(25);
    }

    // Deterministic under same seed, distinct metrics under different seed
    const repeat = runPostFrontierProofSuite(2028);
    expect(repeat).toEqual(report);
    const otherSeed = runPostFrontierProofSuite(9001);
    expect(otherSeed.allSevenProven).toBe(true);
    expect(otherSeed.proofs[0]?.engineScore).not.toBe(report.proofs[0]?.engineScore);
  });

  it('turns each individual proof red when its underlying production engine is mutated', () => {
    const mutants = [
      {
        pillarId: 1,
        override: {
          simulateCounterfactual: () => ({
            observed: {},
            intervened: {},
            counterfactual: {},
            deltas: { focus: 0 },
          }),
        },
      },
      {
        pillarId: 2,
        override: {
          estimateWclsExcursionEffect: () => ({
            eligibleCount: 240,
            marginalExcursionEffect: -0.5,
            stateModerationSlope: 0,
            standardError: 0.1,
            ci95Low: -0.7,
            ci95High: -0.3,
            naiveDifferenceInMeans: -0.1,
            policyRecommendation: 'silence_preferred' as const,
          }),
        },
      },
      {
        pillarId: 3,
        override: {
          evaluateSheafCoherence: () => ({
            totalEnergy: 0,
            coherent: true,
            obstructions: [],
            suggestedRebalance: [],
            summary: 'mutant',
          }),
        },
      },
      {
        pillarId: 4,
        override: {
          solveLifeParetoFrontier: () => ({
            baselineCoherenceEnergy: 1,
            baselineCoherent: false,
            evaluated: [],
            paretoFrontier: [],
            recommendedMove: null,
            tomorrowBrief: 'mutant',
          }),
        },
      },
      {
        pillarId: 5,
        override: {
          evaluateEpistemicAntiSycophancy: () => ({
            stance: 'evidence_grounded' as const,
            objectivePosterior: 0.9,
            overconfidenceGap: 0,
            basilSycophancyScore: 0,
            sycophancyBlocked: false,
            calibratedFrictionDirective: 'mutant',
          }),
        },
      },
      {
        pillarId: 6,
        override: {
          evaluateSurpriseGate: () => ({
            klDivergence: 0,
            predictionZScore: 0,
            surpriseScore: 0,
            writeStrength: 1,
            action: 'deep_encode' as const,
            triggerBeliefDrift: false,
          }),
        },
      },
      {
        pillarId: 7,
        override: {
          runSpreadingActivation: () => [],
        },
      },
    ];

    for (const { pillarId, override } of mutants) {
      const rep = runPostFrontierProofSuite(2028, override);
      expect(rep.allSevenProven).toBe(false);
      expect(rep.passedCount).toBe(6);
      expect(rep.proofs.find((p) => p.pillarId === pillarId)?.passed).toBe(false);
    }
  });

  it('enforces flag-off parity, payload bounds, and 200 OK admin proof route', async () => {
    delete process.env.POST_FRONTIER_PROOF_SUITE;
    const offRes = makeMockRes();
    expect(
      await handlePostFrontierProofRoutes(
        makeMockReq('POST', { seed: 2028 }),
        offRes.res,
        '/api/intelligent-routing/frontier-evals/post-frontier-proof'
      )
    ).toBe(false);

    process.env.POST_FRONTIER_PROOF_SUITE = 'on';
    const badRes = makeMockRes();
    expect(
      await handlePostFrontierProofRoutes(
        makeMockReq('POST', { seed: 'not-a-number' }),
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
    expect(okRes.body().report.allSevenProven).toBe(true);
    expect(okRes.body().report.passedCount).toBe(7);
  });
});

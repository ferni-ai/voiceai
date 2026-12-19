import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePostFrontierDpCausalRoutes } from '../../../servers/api/routes/post-frontier-dp-causal.js';
import { aggregateDpCausalGradients, shrinkPersonalScmWithPrior } from '../dp-federated-causal.js';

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

describe('Post-Frontier P4 (Pillar 6) — DP-Federated Hierarchical-Bayes Causal Wisdom', () => {
  afterEach(() => {
    delete process.env.POST_FRONTIER_DP_FEDERATED_CAUSAL;
  });

  it('uses fixed public edge schema, noisy count thresholding, and never leaks exact counts or deterministic boundaries', () => {
    // 1. Neighboring cohorts differing by 1 carrier at the threshold (10 vs 9 at floor=10):
    //    release presence MUST be stochastic and overlapping on BOTH cohorts (never 100% vs 0%),
    //    and published noisyContributorCount MUST NOT equal exact integer count.
    const schema = ['sleep->energy', 'rare_edge->mood'];
    const makeNeighbor = (rareCarriers: number) =>
      Array.from({ length: 120 }, (_, i) => ({
        edgeEffects: {
          'sleep->energy': i === 0 ? 999 : 0.35,
          ...(i < rareCarriers ? { 'rare_edge->mood': 0.2 } : {}),
        },
      }));
    const cohort10 = makeNeighbor(10);
    const cohort9 = makeNeighbor(9);

    let released10 = 0;
    let released9 = 0;
    const commonCounts = new Set<number>();
    let exactCountMatches = 0;
    const trials = 80;
    for (let t = 0; t < trials; t += 1) {
      const r10 = aggregateDpCausalGradients({
        archetypeId: 'founders',
        publicEdgeKeys: schema,
        contributors: cohort10,
        epsilon: 1.0,
        delta: 1e-5,
        clipNorm: 0.5,
        minCohortSize: 10,
      });
      const r9 = aggregateDpCausalGradients({
        archetypeId: 'founders',
        publicEdgeKeys: schema,
        contributors: cohort9,
        epsilon: 1.0,
        delta: 1e-5,
        clipNorm: 0.5,
        minCohortSize: 10,
      });
      // Budget & noise sigmas are strictly identical across neighboring cohorts (fixed public schema K=2)
      expect(r10.privacyGuarantee.perQueryEpsilon).toBe(r9.privacyGuarantee.perQueryEpsilon);
      expect(r10.privacyGuarantee.countNoiseSigma).toBe(r9.privacyGuarantee.countNoiseSigma);
      expect(r10.privacyGuarantee.sumNoiseSigma).toBe(r9.privacyGuarantee.sumNoiseSigma);

      if (r10.archetypePrior['rare_edge->mood']) released10 += 1;
      if (r9.archetypePrior['rare_edge->mood']) released9 += 1;
      const common = r10.archetypePrior['sleep->energy'];
      if (common) {
        commonCounts.add(common.noisyContributorCount);
        if (common.noisyContributorCount === 120) exactCountMatches += 1;
      }
    }
    // Overlapping non-deterministic presence at threshold for both 10 and 9 carriers
    expect(released10).toBeGreaterThan(5);
    expect(released10).toBeLessThan(trials - 5);
    expect(released9).toBeGreaterThan(5);
    expect(released9).toBeLessThan(trials - 5);
    // noisyContributorCount varies continuously and is never locked to exact integer 120
    expect(commonCounts.size).toBeGreaterThan(50);
    expect(exactCountMatches).toBeLessThan(3);

    // 2. Public-only priorVariance: zero-variance vs high-variance cohorts yield identical priorVariance
    const zeroVarCohort = Array.from({ length: 80 }, () => ({ edgeEffects: { 'a->b': 0.2 } }));
    const highVarCohort = Array.from({ length: 80 }, (_, i) => ({
      edgeEffects: { 'a->b': i % 2 === 0 ? 0.5 : -0.5 },
    }));
    const rZero = aggregateDpCausalGradients({
      archetypeId: 'x',
      publicEdgeKeys: ['a->b'],
      contributors: zeroVarCohort,
      minCohortSize: 10,
    });
    const rHigh = aggregateDpCausalGradients({
      archetypeId: 'x',
      publicEdgeKeys: ['a->b'],
      contributors: highVarCohort,
      minCohortSize: 10,
    });
    expect(rZero.archetypePrior['a->b']?.priorVariance).toBe(
      rHigh.archetypePrior['a->b']?.priorVariance
    );
  });

  it('transitions monotonically from Day-1 cold start to personalized SCM via Empirical-Bayes shrinkage', () => {
    const prior = {
      'sleep->energy': { mean: 0.4, priorVariance: 0.04, noisyContributorCount: 51.23 },
    };

    const day1 = shrinkPersonalScmWithPrior({
      archetypePrior: prior,
      personalObservations: [
        { edgeKey: 'sleep->energy', observedMean: 0, observationVariance: 0.16, sampleCount: 0 },
      ],
    });
    expect(day1.overallRegime).toBe('day1_cold_start');
    expect(day1.edges[0]?.personalWeight).toBe(0);
    expect(day1.edges[0]?.posteriorMean).toBeCloseTo(0.4, 4);

    const month1 = shrinkPersonalScmWithPrior({
      archetypePrior: prior,
      personalObservations: [
        { edgeKey: 'sleep->energy', observedMean: 0.7, observationVariance: 0.16, sampleCount: 4 },
      ],
    });
    expect(month1.overallRegime).toBe('hybrid_shrunk');
    expect(month1.edges[0]?.personalWeight).toBeCloseTo(0.5, 3);
    expect(month1.edges[0]?.posteriorMean).toBeCloseTo(0.55, 3);

    const month3 = shrinkPersonalScmWithPrior({
      archetypePrior: prior,
      personalObservations: [
        { edgeKey: 'sleep->energy', observedMean: 0.7, observationVariance: 0.16, sampleCount: 36 },
      ],
    });
    expect(month3.overallRegime).toBe('personalized_scm');
    expect(month3.edges[0]?.personalWeight ?? 0).toBeGreaterThan(0.85);
    expect(month3.edges[0]?.posteriorMean ?? 0).toBeGreaterThan(0.65);
  });

  it('enforces flag-off parity, auth, and strict payload validation on routes', async () => {
    delete process.env.POST_FRONTIER_DP_FEDERATED_CAUSAL;
    const offRes = makeMockRes();
    expect(
      await handlePostFrontierDpCausalRoutes(
        makeMockReq('POST', {}, 'user-1'),
        offRes.res,
        '/api/frontier/wisdom/dp-federated-shrink'
      )
    ).toBe(false);

    process.env.POST_FRONTIER_DP_FEDERATED_CAUSAL = 'on';

    const unauthRes = makeMockRes();
    expect(
      await handlePostFrontierDpCausalRoutes(
        makeMockReq('POST', {}),
        unauthRes.res,
        '/api/frontier/wisdom/dp-federated-shrink'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    // Caller-supplied noiseSeed MUST be rejected with 400
    const seededRes = makeMockRes();
    expect(
      await handlePostFrontierDpCausalRoutes(
        makeMockReq(
          'POST',
          {
            archetypeId: 'founders',
            publicEdgeKeys: ['a->b'],
            contributors: Array.from({ length: 12 }, () => ({ edgeEffects: { 'a->b': 0.2 } })),
            noiseSeed: 42,
          },
          'user-1'
        ),
        seededRes.res,
        '/api/frontier/wisdom/dp-federated-aggregate'
      )
    ).toBe(true);
    expect(seededRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handlePostFrontierDpCausalRoutes(
        makeMockReq(
          'POST',
          {
            archetypePrior: {
              'walk->calm': { mean: 0.3, priorVariance: 0.04, noisyContributorCount: 24.7 },
            },
            personalObservations: [],
          },
          'user-1'
        ),
        okRes.res,
        '/api/frontier/wisdom/dp-federated-shrink'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({
      success: true,
      result: { overallRegime: 'day1_cold_start' },
    });
  });
});

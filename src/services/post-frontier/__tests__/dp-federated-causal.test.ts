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

  it('enforces k-anonymity floor, L2 outlier clipping, and (epsilon, delta)-DP Gaussian noise', () => {
    const blocked = aggregateDpCausalGradients({
      archetypeId: 'founder_parents',
      contributors: [{ edgeEffects: { 'sleep->energy': 0.4 } }],
      minCohortSize: 10,
    });
    expect(blocked.released).toBe(false);
    expect(blocked.privacyGuarantee.kAnonymitySatisfied).toBe(false);
    expect(blocked.privacyGuarantee.piiTransmitted).toBe(false);

    const contributors = Array.from({ length: 120 }, (_, i) => ({
      edgeEffects: {
        'sleep->energy': i === 0 ? 999 : 0.35,
        ...(i < 10 ? { 'rare_edge->mood': 0.2 } : {}),
      },
    }));
    const released = aggregateDpCausalGradients({
      archetypeId: 'founder_parents',
      contributors,
      epsilon: 1.0,
      delta: 1e-5,
      clipNorm: 0.5,
      minCohortSize: 10,
    });
    expect(released.released).toBe(true);
    expect(released.privacyGuarantee.kAnonymitySatisfied).toBe(true);
    expect(released.privacyGuarantee.releasedEdgeCount).toBe(2);
    expect(released.privacyGuarantee.perEdgeEpsilon).toBeCloseTo(0.5, 4);

    // F3: rare edge (n=10 in cohort of 120) must use n=10 sensitivity & composed budget
    const rareEdge = released.archetypePrior['rare_edge->mood'];
    const expectedMinRareSigma =
      (((2 * 0.5) / 10) * Math.sqrt(2 * Math.log(1.25 / (1e-5 / 2)))) / 0.5;
    expect(rareEdge?.edgeNoiseSigma ?? 0).toBeGreaterThanOrEqual(expectedMinRareSigma - 1e-4);

    // F2: priorVariance uses public DP bound only (does not leak exact empirical variance)
    const zeroVarCohort = Array.from({ length: 20 }, () => ({ edgeEffects: { 'a->b': 0.2 } }));
    const highVarCohort = Array.from({ length: 20 }, (_, i) => ({
      edgeEffects: { 'a->b': i % 2 === 0 ? 0.5 : -0.5 },
    }));
    const rZero = aggregateDpCausalGradients({
      archetypeId: 'x',
      contributors: zeroVarCohort,
      minCohortSize: 10,
    });
    const rHigh = aggregateDpCausalGradients({
      archetypeId: 'x',
      contributors: highVarCohort,
      minCohortSize: 10,
    });
    expect(rZero.archetypePrior['a->b']?.priorVariance).toBe(
      rHigh.archetypePrior['a->b']?.priorVariance
    );
  });

  it('transitions monotonically from Day-1 cold start to personalized SCM via Empirical-Bayes shrinkage', () => {
    const prior = {
      'sleep->energy': { mean: 0.4, priorVariance: 0.04, contributorCount: 50 },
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

    const badRes = makeMockRes();
    expect(
      await handlePostFrontierDpCausalRoutes(
        makeMockReq('POST', { archetypePrior: 'bad' }, 'user-1'),
        badRes.res,
        '/api/frontier/wisdom/dp-federated-shrink'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    // F1: caller-supplied noiseSeed MUST be rejected with 400 so caller cannot cancel DP noise
    const seededRes = makeMockRes();
    expect(
      await handlePostFrontierDpCausalRoutes(
        makeMockReq(
          'POST',
          {
            archetypeId: 'founders',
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
              'walk->calm': { mean: 0.3, priorVariance: 0.04, contributorCount: 25 },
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

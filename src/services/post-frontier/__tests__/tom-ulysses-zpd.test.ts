import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePostFrontierTomRoutes } from '../../../servers/api/routes/post-frontier-tom.js';
import {
  analyzeRelationshipToM,
  evaluateUlyssesContract,
  evaluateZpdScaffolding,
} from '../tom-ulysses-zpd.js';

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

describe('Post-Frontier P3 — Ulysses Contracts, Level-k ToM & ZPD Scaffolding', () => {
  afterEach(() => {
    delete process.env.POST_FRONTIER_TOM_ULYSSES;
  });

  it('detects hyperbolic preference reversal under stress and fails closed on safetyHold', () => {
    const reversed = evaluateUlyssesContract({
      contractLabel: 'No impulsive big purchases after 9pm when exhausted',
      immediateReward: 6,
      delayedLongTermReward: 9.5,
      delayHours: 24,
      calmDiscountRateK: 0.02,
      currentFatigueStress: 0.9,
      coolingOffHours: 12,
      nowIso: '2026-12-18T22:00:00.000Z',
    });
    expect(reversed.reversalDetected).toBe(true);
    expect(reversed.action).toBe('hold_cooling_off');
    expect(reversed.coolingOffUntilIso).toBe('2026-12-19T10:00:00.000Z');

    const held = evaluateUlyssesContract({
      contractLabel: 'No impulsive big purchases',
      immediateReward: 6,
      delayedLongTermReward: 9.5,
      delayHours: 24,
      currentFatigueStress: 0.9,
      nowIso: '2026-12-18T22:00:00.000Z',
      safetyHold: true,
    });
    expect(held.action).toBe('suppressed');
    expect(held.safetySuppressed).toBe(true);

    // Two-sided mutant killers: low-stress aligned choice returns allow
    const lowStress = evaluateUlyssesContract({
      contractLabel: 'No impulsive big purchases',
      immediateReward: 6,
      delayedLongTermReward: 9.5,
      delayHours: 24,
      calmDiscountRateK: 0.02,
      currentFatigueStress: 0.05,
      nowIso: '2026-12-18T09:00:00.000Z',
    });
    expect(lowStress.reversalDetected).toBe(false);
    expect(lowStress.action).toBe('allow');

    // Calm self already prefers immediate option -> allow (no false reversal)
    const calmPrefersImm = evaluateUlyssesContract({
      contractLabel: 'Small routine choice',
      immediateReward: 8.5,
      delayedLongTermReward: 9.0,
      delayHours: 24,
      calmDiscountRateK: 0.02,
      currentFatigueStress: 0.9,
      nowIso: '2026-12-18T22:00:00.000Z',
    });
    expect(calmPrefersImm.reversalDetected).toBe(false);
    expect(calmPrefersImm.action).toBe('allow');
  });

  it('pinpoints Level-2 asymmetric expectation gap and Pareto win-win bridge', () => {
    const tom = analyzeRelationshipToM({
      otherLabel: 'Alex',
      axes: [
        {
          axis: 'status_control',
          selfPriority: 0.15,
          estimatedOtherPriority: 0.2,
          whatOtherThinksSelfWants: 0.85,
        },
        {
          axis: 'shared_weekend_calm',
          selfPriority: 0.9,
          estimatedOtherPriority: 0.88,
          whatOtherThinksSelfWants: 0.75,
        },
      ],
    });
    expect(tom.misunderstandingAxis).toBe('status_control');
    expect(tom.maxExpectationGap).toBeCloseTo(0.7, 3);
    expect(tom.paretoBridgeAxis).toBe('shared_weekend_calm');
    expect(tom.conflictRisk).toBe('high');
    expect(tom.thirtySecondOpening).toContain('shared_weekend_calm');
  });

  it('fades ZPD scaffolding from active_guidance to next_frontier_stretch as mastery and agency rise', () => {
    const novice = evaluateZpdScaffolding({
      domain: 'negotiation',
      domainMastery: 0.2,
      independentStreakCount: 0,
      agencySignals: {
        independentDecisionsCount: 1,
        realWorldFollowThroughRate: 0.3,
        calmEnergyScore: 0.4,
        humanConnectionRatio: 0.4,
        reassuranceLoopCount: 0,
        unsolicitedCheckInDependency: 0.2,
      },
    });
    expect(novice.tier).toBe('active_guidance');

    const fluent = evaluateZpdScaffolding({
      domain: 'negotiation',
      domainMastery: 0.86,
      independentStreakCount: 7,
      agencySignals: {
        independentDecisionsCount: 9,
        realWorldFollowThroughRate: 0.92,
        calmEnergyScore: 0.85,
        humanConnectionRatio: 0.85,
        reassuranceLoopCount: 0,
        unsolicitedCheckInDependency: 0.05,
      },
    });
    expect(fluent.tier).toBe('next_frontier_stretch');
    expect(fluent.targetChallengeDifficulty).toBeGreaterThan(0.9);

    // Middle ZPD tiers (readiness 0.35-0.80 -> light_prompt and silent_witness)
    const emerging = evaluateZpdScaffolding({
      domain: 'negotiation',
      domainMastery: 0.45,
      independentStreakCount: 2,
      agencySignals: {
        independentDecisionsCount: 3,
        realWorldFollowThroughRate: 0.6,
        calmEnergyScore: 0.55,
        humanConnectionRatio: 0.6,
        reassuranceLoopCount: 0,
        unsolicitedCheckInDependency: 0.15,
      },
    });
    expect(emerging.tier).toBe('light_prompt');

    const reliable = evaluateZpdScaffolding({
      domain: 'negotiation',
      domainMastery: 0.72,
      independentStreakCount: 5,
      agencySignals: {
        independentDecisionsCount: 6,
        realWorldFollowThroughRate: 0.75,
        calmEnergyScore: 0.7,
        humanConnectionRatio: 0.7,
        reassuranceLoopCount: 0,
        unsolicitedCheckInDependency: 0.1,
      },
    });
    expect(reliable.tier).toBe('silent_witness');

    // Dependency-risk fade branch (dependencyRisk >= 0.55 forces fading even at low mastery)
    const dependent = evaluateZpdScaffolding({
      domain: 'negotiation',
      domainMastery: 0.2,
      independentStreakCount: 0,
      agencySignals: {
        independentDecisionsCount: 0,
        realWorldFollowThroughRate: 0.2,
        calmEnergyScore: 0.3,
        humanConnectionRatio: 0.1,
        reassuranceLoopCount: 10,
        unsolicitedCheckInDependency: 0.9,
      },
    });
    expect(dependent.dependencyRisk).toBeGreaterThanOrEqual(0.55);
    expect(['light_prompt', 'silent_witness']).toContain(dependent.tier);
  });

  it('enforces flag-off parity, verified auth, and strict payload validation', async () => {
    delete process.env.POST_FRONTIER_TOM_ULYSSES;
    const offRes = makeMockRes();
    expect(
      await handlePostFrontierTomRoutes(
        makeMockReq('POST', {}, 'user-1'),
        offRes.res,
        '/api/frontier/post-frontier/ulysses'
      )
    ).toBe(false);

    process.env.POST_FRONTIER_TOM_ULYSSES = 'on';

    const unauthRes = makeMockRes();
    expect(
      await handlePostFrontierTomRoutes(
        makeMockReq('POST', {}),
        unauthRes.res,
        '/api/frontier/post-frontier/theory-of-mind'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handlePostFrontierTomRoutes(
        makeMockReq('POST', { otherLabel: '' }, 'user-1'),
        badRes.res,
        '/api/frontier/post-frontier/theory-of-mind'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    // Non-ISO nowIso must be rejected with 400
    const badIsoRes = makeMockRes();
    expect(
      await handlePostFrontierTomRoutes(
        makeMockReq(
          'POST',
          {
            contractLabel: 'Rule',
            immediateReward: 5,
            delayedLongTermReward: 9,
            delayHours: 24,
            currentFatigueStress: 0.8,
            nowIso: 'not-a-valid-date',
          },
          'user-1'
        ),
        badIsoRes.res,
        '/api/frontier/post-frontier/ulysses'
      )
    ).toBe(true);
    expect(badIsoRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handlePostFrontierTomRoutes(
        makeMockReq(
          'POST',
          {
            otherLabel: 'Sam',
            axes: [
              {
                axis: 'clarity',
                selfPriority: 0.85,
                estimatedOtherPriority: 0.8,
                whatOtherThinksSelfWants: 0.8,
              },
            ],
          },
          'user-1'
        ),
        okRes.res,
        '/api/frontier/post-frontier/theory-of-mind'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({
      success: true,
      analysis: { conflictRisk: 'low', paretoBridgeAxis: 'clarity' },
    });
  });
});

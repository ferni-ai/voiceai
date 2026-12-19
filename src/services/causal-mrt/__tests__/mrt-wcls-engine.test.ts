import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../servers/api/request-identity.js', () => ({
  getVerifiedUserId: vi.fn(() => 'uid-mrt-1'),
}));

import {
  assignMrtDecisionPoint,
  estimateWclsExcursionEffect,
  type MrtDecisionRecord,
} from '../index.js';
import { handleFrontierMrtRoutes } from '../../../servers/api/routes/frontier-mrt.js';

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

describe('MRT Propensity Assigner & WCLS Causal Excursion Estimator', () => {
  afterEach(() => {
    delete process.env.FRONTIER_MRT_WCLS;
  });

  it('enforces quiet hours, daily burden cap, and positivity bounds [0.15, 0.85]', () => {
    const quiet = assignMrtDecisionPoint({
      userId: 'u1',
      decisionPointId: 'dp-1',
      available: true,
      inQuietHours: true,
      nudgesToday: 0,
      dailyBurdenCap: 3,
      targetPropensity: 0.6,
    });
    expect(quiet.eligible).toBe(false);
    expect(quiet.action).toBe(0);
    expect(quiet.reason).toBe('quiet_hours');

    const capped = assignMrtDecisionPoint({
      userId: 'u1',
      decisionPointId: 'dp-2',
      available: true,
      inQuietHours: false,
      nudgesToday: 3,
      dailyBurdenCap: 3,
      targetPropensity: 0.6,
    });
    expect(capped.eligible).toBe(false);
    expect(capped.reason).toBe('burden_cap_reached');

    const clamped = assignMrtDecisionPoint({
      userId: 'u1',
      decisionPointId: 'dp-3',
      available: true,
      inQuietHours: false,
      nudgesToday: 0,
      dailyBurdenCap: 3,
      targetPropensity: 0.99,
    });
    expect(clamped.eligible).toBe(true);
    expect(clamped.propensity).toBe(0.85);
  });

  it('recovers true causal excursion effect and moderation under severe time-varying confounding', () => {
    // True DGP:
    //   state S in {-1 (high stress), +1 (calm)}
    //   propensity p(S) = 0.2 when calm (+1), 0.8 when stressed (-1) -> heavy confounding!
    //   outcome Y = 0.5 + 0.9*S + (0.25 + 0.40*S) * A
    //   True marginal causal excursion effect beta0 = +0.25, moderation beta1 = +0.40.
    //   Naive diff-in-means is NEGATIVE because nudges happen mostly when S = -1!
    const records: MrtDecisionRecord[] = [];
    for (let i = 0; i < 200; i += 1) {
      const stateScore = i % 2 === 0 ? 1 : -1;
      const propensity = stateScore === 1 ? 0.2 : 0.8;
      const draw = assignMrtDecisionPoint({
        userId: 'u-confound',
        decisionPointId: `dp-${i}`,
        available: true,
        inQuietHours: false,
        nudgesToday: 0,
        dailyBurdenCap: 10,
        targetPropensity: propensity,
        seed: 'wcls-test-seed',
      });
      const action = draw.action;
      const outcome = 0.5 + 0.9 * stateScore + (0.25 + 0.4 * stateScore) * action;
      records.push({ available: true, action, propensity: draw.propensity, stateScore, outcome });
    }

    const est = estimateWclsExcursionEffect(records);
    expect(est.eligibleCount).toBe(200);
    expect(est.naiveDifferenceInMeans).toBeLessThan(-0.2); // naive gets the WRONG sign!
    expect(est.marginalExcursionEffect).toBeCloseTo(0.25, 1);
    expect(est.stateModerationSlope).toBeCloseTo(0.4, 1);
    expect(est.policyRecommendation).toBe('nudge_positive');
  });

  it('preserves flag-off parity and validates flag-on requests including literal null', async () => {
    const offRes = makeRes();
    expect(
      await handleFrontierMrtRoutes(makeReq('POST', {}), offRes.res, '/wearables/causal-mrt')
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.FRONTIER_MRT_WCLS = 'on';

    const nullRes = makeRes();
    await handleFrontierMrtRoutes(makeReq('POST', null), nullRes.res, '/wearables/causal-mrt');
    expect(nullRes.status()).toBe(400);

    const okRes = makeRes();
    await handleFrontierMrtRoutes(
      makeReq('POST', {
        decision: {
          decisionPointId: 'dp-morning-1',
          available: true,
          inQuietHours: false,
          nudgesToday: 0,
          dailyBurdenCap: 3,
          targetPropensity: 0.5,
        },
      }),
      okRes.res,
      '/wearables/causal-mrt'
    );
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({ success: true, assignment: { eligible: true } });
  });
});

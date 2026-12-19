import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePostFrontierSynthesisRoutes } from '../../../servers/api/routes/post-frontier-synthesis.js';
import {
  estimateAkrasiaProfile,
  evaluateConformalScmIntervention,
  evaluateHumanGrowthTrajectory,
} from '../akrasia-aci-growth.js';
import {
  detectAvoidanceVoidsH2,
  simulateRelationshipRehearsal,
  type Point3D,
} from '../tda-voids-and-rehearsal.js';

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

describe('Post-Frontier P5 — Deep Upgrades for Pillars 2, 3, 4, 5 & 7', () => {
  afterEach(() => {
    delete process.env.POST_FRONTIER_FULL_SYNTHESIS;
  });

  it('detects H2 avoidance cavities on orbited empty spheres and avoids false positives on visited topics', () => {
    // 16 points evenly distributed on unit sphere around [0, 0, 0] (all 8 octants, empty core!)
    const shell: Point3D[] = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          shell.push([sx * 0.8, sy * 0.8, sz * 0.8]);
          shell.push([sx * 0.9, sy * 0.7, sz * 0.85]);
        }
      }
    }
    const analysis = detectAvoidanceVoidsH2({
      trajectory: shell,
      topics: [
        { topic: 'cofounder_equity', centroid: [0, 0, 0] },
        { topic: 'daily_standup', centroid: [0.8, 0.8, 0.8] },
      ],
    });
    expect(analysis.voidsDetected).toBe(1);
    expect(analysis.topVoid?.topic).toBe('cofounder_equity');
    expect(analysis.topVoid?.octantCoverage).toBe(1);
  });

  it('calibrates 3-turn Level-k rehearsal to partner style and estimates online akrasia k_i', () => {
    const plan = simulateRelationshipRehearsal({
      otherLabel: 'Jordan',
      otherStyle: 'defensive',
      misunderstandingAxis: 'timeline_slip',
      paretoBridgeAxis: 'sustainable_launch',
      stakesLevel: 'high',
    });
    expect(plan.turns).toHaveLength(3);
    expect(plan.turns[0]?.script).toContain('sustainable_launch');

    const profile = estimateAkrasiaProfile([
      {
        domain: 'late_night_spend',
        hourOfDay: 22,
        immediateReward: 5,
        delayedReward: 9,
        delayHours: 24,
        choseImmediate: true,
      },
      {
        domain: 'late_night_spend',
        hourOfDay: 22,
        immediateReward: 4.5,
        delayedReward: 9,
        delayHours: 24,
        choseImmediate: true,
      },
      {
        domain: 'late_night_spend',
        hourOfDay: 23,
        immediateReward: 4,
        delayedReward: 9,
        delayHours: 24,
        choseImmediate: true,
      },
      {
        domain: 'morning_fitness',
        hourOfDay: 8,
        immediateReward: 5,
        delayedReward: 8,
        delayHours: 24,
        choseImmediate: false,
      },
      {
        domain: 'morning_fitness',
        hourOfDay: 8,
        immediateReward: 5.5,
        delayedReward: 8,
        delayHours: 24,
        choseImmediate: false,
      },
    ]);
    expect(profile.highestRiskDomain).toBe('late_night_spend');
    expect(profile.peakAkrasiaHours).toContain(22);
  });

  it('wraps Personal SCM in ACI with 3-day reversible experiment fallback and verifies autonomous human growth', () => {
    const observations = Array.from({ length: 12 }, (_, i) => ({
      sleep: 6 + (i % 4) * 0.6,
      energy: 0.35 + 0.08 * (6 + (i % 4) * 0.6) + (i % 2) * 0.01,
    }));
    const shifted = evaluateConformalScmIntervention({
      graph: { variables: ['sleep', 'energy'], parents: { sleep: [], energy: ['sleep'] } },
      observations,
      observedDay: { sleep: 6, energy: 0.8 },
      interventions: { sleep: 8 },
      targetVariable: 'energy',
      historicalTargetResiduals: [0.02, 0.03, 0.02, 0.03, 0.02, 0.35, 0.42, 0.48, 0.52, 0.6],
    });
    expect(shifted.regimeShiftDetected).toBe(true);
    expect(shifted.recommendationMode).toBe('reversible_3day_experiment');
    expect(shifted.conformalUpper).toBeGreaterThan(shifted.counterfactualPoint);

    const growth = evaluateHumanGrowthTrajectory([
      {
        periodLabel: 'Month 1',
        brierScore: 0.28,
        emotionalRecoveryHours: 14,
        delegationRate: 0.25,
        conflictRepairHours: 36,
        scaffoldingLevel: 0.85,
      },
      {
        periodLabel: 'Month 12',
        brierScore: 0.14,
        emotionalRecoveryHours: 4,
        delegationRate: 0.68,
        conflictRepairHours: 6,
        scaffoldingLevel: 0.2,
      },
    ]);
    expect(growth.autonomousGrowthProven).toBe(true);
    expect(growth.scaffoldingFadeDelta).toBeCloseTo(0.65, 3);
  });

  it('enforces flag-off parity, auth, and route validation', async () => {
    delete process.env.POST_FRONTIER_FULL_SYNTHESIS;
    const offRes = makeMockRes();
    expect(
      await handlePostFrontierSynthesisRoutes(
        makeMockReq('POST', {}, 'user-1'),
        offRes.res,
        '/api/ambient-mode/scm/post-frontier/rehearsal'
      )
    ).toBe(false);

    process.env.POST_FRONTIER_FULL_SYNTHESIS = 'on';
    const unauthRes = makeMockRes();
    expect(
      await handlePostFrontierSynthesisRoutes(
        makeMockReq('POST', {}),
        unauthRes.res,
        '/api/ambient-mode/scm/post-frontier/rehearsal'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const okRes = makeMockRes();
    expect(
      await handlePostFrontierSynthesisRoutes(
        makeMockReq(
          'POST',
          {
            otherLabel: 'Sam',
            otherStyle: 'collaborative',
            misunderstandingAxis: 'scope',
            paretoBridgeAxis: 'quality',
            stakesLevel: 'medium',
          },
          'user-1'
        ),
        okRes.res,
        '/api/ambient-mode/scm/post-frontier/rehearsal'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({ success: true, plan: { otherStyle: 'collaborative' } });
  });
});

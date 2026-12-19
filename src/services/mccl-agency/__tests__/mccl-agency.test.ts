import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handleFrontierMcclRoutes } from '../../../servers/api/routes/frontier-mccl.js';
import { evaluateHumanAgency, optimizeMemoryPolicy } from '../index.js';

function makeMockReq(method: string, bodyText: string): IncomingMessage {
  const emitter = new EventEmitter();
  const req = Object.assign(emitter, {
    method,
    headers: { 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  void Promise.resolve().then(() => {
    emitter.emit('data', Buffer.from(bodyText, 'utf8'));
    emitter.emit('end');
  });
  return req as unknown as IncomingMessage;
}

function makeMockRes(): {
  res: ServerResponse;
  getStatus: () => number;
  getBody: () => unknown;
} {
  let status = 0;
  let body = '';
  const mock = {
    headersSent: false,
    writeHead(code: number) {
      status = code;
      mock.headersSent = true;
      return mock;
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
      mock.headersSent = true;
      return mock;
    },
  };
  return {
    res: mock as unknown as ServerResponse,
    getStatus: () => status,
    getBody: () => (body ? JSON.parse(body) : null),
  };
}

describe('Dual-Loop MCCL Memory Policy & Human-Agency Index', () => {
  const prevFlag = process.env.FRONTIER_MCCL_AGENCY;

  afterEach(() => {
    if (prevFlag === undefined) {
      delete process.env.FRONTIER_MCCL_AGENCY;
    } else {
      process.env.FRONTIER_MCCL_AGENCY = prevFlag;
    }
  });

  it('shifts MCCL weights toward durable uplift channels and penalizes barge-in distractions', () => {
    const res = optimizeMemoryPolicy({
      outcomes: [
        {
          channel: 'prospective_intentions',
          uplift24h: 0.75,
          uplift72h: 0.85,
          bargeInPenalty: 0.0,
          distractionPenalty: 0.05,
        },
        {
          channel: 'playbooks',
          uplift24h: -0.1,
          uplift72h: -0.2,
          bargeInPenalty: 0.8,
          distractionPenalty: 0.7,
        },
      ],
      learningRate: 0.9,
    });

    expect(res.dominantChannel).toBe('prospective_intentions');
    expect(res.updatedWeights.prospective_intentions).toBeGreaterThan(
      res.updatedWeights.playbooks * 2
    );
    expect(res.updatedWeights.playbooks).toBeGreaterThanOrEqual(0.05);
    const total =
      res.updatedWeights.playbooks +
      res.updatedWeights.prospective_intentions +
      res.updatedWeights.decision_rules +
      res.updatedWeights.verbatim_episodes;
    expect(total).toBeCloseTo(1, 3);
  });

  it('elevates high-salience verbatim needles via JAM when KL surprise spikes', () => {
    const candidates = [
      {
        id: 'summary-match',
        snippet: 'General career reflection from last month',
        domain: 'career',
        semanticMatch: 0.9,
        exactQuoteSalience: 0.15,
        ageDays: 5,
      },
      {
        id: 'verbatim-needle',
        snippet: 'Exact quote: I promised Maya I would never miss her Saturday recital again',
        domain: 'relationships',
        semanticMatch: 0.55,
        exactQuoteSalience: 0.98,
        ageDays: 20,
      },
    ];

    const calm = optimizeMemoryPolicy({
      outcomes: [
        {
          channel: 'decision_rules',
          uplift24h: 0.2,
          uplift72h: 0.2,
          bargeInPenalty: 0,
          distractionPenalty: 0,
        },
      ],
      surpriseSpike: 0.1,
      verbatimCandidates: candidates,
    });
    const surprised = optimizeMemoryPolicy({
      outcomes: [
        {
          channel: 'decision_rules',
          uplift24h: 0.2,
          uplift72h: 0.2,
          bargeInPenalty: 0,
          distractionPenalty: 0,
        },
      ],
      surpriseSpike: 0.95,
      verbatimCandidates: candidates,
    });

    expect(calm.effectiveSurpriseBoost).toBe(0);
    expect(surprised.effectiveSurpriseBoost).toBeGreaterThan(0.8);
    expect(surprised.topNeedles[0]?.id).toBe('verbatim-needle');
    expect(surprised.topNeedles[0]?.verbatimBoostApplied).toBe(true);
    expect(surprised.updatedWeights.verbatim_episodes).toBeGreaterThan(
      calm.updatedWeights.verbatim_episodes
    );
  });

  it('rewards real-world thriving and penalizes AI reassurance dependency loops', () => {
    const thriving = evaluateHumanAgency({
      independentDecisionsCount: 10,
      realWorldFollowThroughRate: 0.88,
      calmEnergyScore: 0.82,
      humanConnectionRatio: 0.85,
      reassuranceLoopCount: 0,
      unsolicitedCheckInDependency: 0.08,
      windowDays: 14,
    });
    const dependent = evaluateHumanAgency({
      independentDecisionsCount: 1,
      realWorldFollowThroughRate: 0.35,
      calmEnergyScore: 0.4,
      humanConnectionRatio: 0.2,
      reassuranceLoopCount: 9,
      unsolicitedCheckInDependency: 0.82,
      windowDays: 14,
    });

    expect(thriving.attachmentSeverity).toBe('normal');
    expect(thriving.shouldEncourageHumanConnection).toBe(false);
    expect(thriving.intervention).toBeNull();
    expect(thriving.thrivingScore).toBeGreaterThan(0.75);
    expect(thriving.dependencyRisk).toBeLessThan(0.15);

    expect(['significant', 'critical']).toContain(dependent.attachmentSeverity);
    expect(dependent.shouldEncourageHumanConnection).toBe(true);
    expect(dependent.intervention).not.toBeNull();
    expect(dependent.humanConnectionSuggestions.length).toBeGreaterThan(0);
    expect(dependent.dependencyRisk).toBeGreaterThan(0.65);
    expect(dependent.thrivingScore).toBeLessThan(0.25);
    expect(dependent.componentBreakdown.dependencyPenalty).toBeGreaterThan(0.25);

    const held = evaluateHumanAgency({
      independentDecisionsCount: 1,
      realWorldFollowThroughRate: 0.35,
      calmEnergyScore: 0.4,
      humanConnectionRatio: 0.2,
      reassuranceLoopCount: 9,
      unsolicitedCheckInDependency: 0.82,
      safetyHold: true,
    });
    expect(held.safetySuppressed).toBe(true);
    expect(held.intervention).toBeNull();
    expect(held.shouldEncourageHumanConnection).toBe(false);
    expect(held.humanConnectionSuggestions).toEqual([]);
  });

  it('preserves flag-off parity and validates flag-on requests including literal null', async () => {
    delete process.env.FRONTIER_MCCL_AGENCY;
    const offRes = makeMockRes();
    const handledOff = await handleFrontierMcclRoutes(
      makeMockReq('POST', JSON.stringify({ agency: {} })),
      offRes.res,
      'mccl-agency'
    );
    expect(handledOff).toBe(false);
    expect(offRes.getStatus()).toBe(0);

    process.env.FRONTIER_MCCL_AGENCY = '1';

    const nullRes = makeMockRes();
    const handledNull = await handleFrontierMcclRoutes(
      makeMockReq('POST', 'null'),
      nullRes.res,
      'mccl-agency'
    );
    expect(handledNull).toBe(true);
    expect(nullRes.getStatus()).toBe(400);

    const badRes = makeMockRes();
    const handledBad = await handleFrontierMcclRoutes(
      makeMockReq('POST', JSON.stringify({ policy: { outcomes: [] } })),
      badRes.res,
      'mccl-agency'
    );
    expect(handledBad).toBe(true);
    expect(badRes.getStatus()).toBe(400);

    const okRes = makeMockRes();
    const handledOk = await handleFrontierMcclRoutes(
      makeMockReq(
        'POST',
        JSON.stringify({
          policy: {
            outcomes: [
              {
                channel: 'decision_rules',
                uplift24h: 0.6,
                uplift72h: 0.7,
                bargeInPenalty: 0.0,
                distractionPenalty: 0.0,
              },
            ],
          },
          agency: {
            independentDecisionsCount: 7,
            realWorldFollowThroughRate: 0.8,
            calmEnergyScore: 0.75,
            humanConnectionRatio: 0.8,
            reassuranceLoopCount: 1,
            unsolicitedCheckInDependency: 0.12,
          },
        })
      ),
      okRes.res,
      'mccl-agency'
    );
    expect(handledOk).toBe(true);
    expect(okRes.getStatus()).toBe(200);
    const payload = okRes.getBody() as {
      success: boolean;
      policy: { dominantChannel: string };
      agency: { attachmentSeverity: string };
    };
    expect(payload.success).toBe(true);
    expect(payload.policy.dominantChannel).toBe('decision_rules');
    expect(payload.agency.attachmentSeverity).toBe('normal');
  });
});

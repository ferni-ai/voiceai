import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { fitPersonalSCM, identifyTopDrivers, simulateCounterfactual } from '../index.js';
import { handleFrontierScmRoutes } from '../../../servers/api/routes/frontier-scm.js';

function makeReq(method: string, body: unknown): IncomingMessage {
  const stream = Readable.from([Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
  stream.method = method;
  return stream;
}

function makeRes(): { res: ServerResponse; status: () => number; body: () => unknown } {
  let code = 0;
  let text = '';
  const res = {
    headersSent: false,
    writeHead(statusCode: number) {
      code = statusCode;
      (res as unknown as { headersSent: boolean }).headersSent = true;
      return res;
    },
    end(chunk?: string) {
      if (chunk) text += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => (text ? JSON.parse(text) : null) };
}

describe('Personal Structural Causal Model & Pearl do-Calculus Counterfactuals', () => {
  const graph = {
    variables: ['sleepHours', 'meetingCount', 'energy', 'focus'],
    parents: {
      sleepHours: [],
      meetingCount: [],
      energy: ['sleepHours'],
      focus: ['energy', 'meetingCount'],
    },
  };

  // Synthetic ground truth: energy = 1 + 0.8*sleepHours + u_e; focus = 2 + 1.5*energy - 0.6*meetingCount + u_f
  // So total causal effect of sleepHours on focus = 0.8 * 1.5 = +1.2 per hour, meetingCount = -0.6 per meeting.
  const observations = Array.from({ length: 40 }, (_, i) => {
    const sleepHours = 5 + (i % 5);
    const meetingCount = (i * 3) % 7;
    const ue = ((i % 3) - 1) * 0.05;
    const uf = (((i + 1) % 3) - 1) * 0.05;
    const energy = 1 + 0.8 * sleepHours + ue;
    const focus = 2 + 1.5 * energy - 0.6 * meetingCount + uf;
    return { sleepHours, meetingCount, energy, focus };
  });

  it('recovers mediated total causal effects and ranks top personal drivers', () => {
    const scm = fitPersonalSCM(graph, observations, 0.01);
    const drivers = identifyTopDrivers(scm, 'focus');

    const sleepDriver = drivers.find((d) => d.cause === 'sleepHours');
    const meetingDriver = drivers.find((d) => d.cause === 'meetingCount');
    expect(sleepDriver?.totalEffectPerUnit).toBeCloseTo(1.2, 1);
    expect(sleepDriver?.direction).toBe('positive');
    expect(meetingDriver?.totalEffectPerUnit).toBeCloseTo(-0.6, 1);
    expect(meetingDriver?.direction).toBe('negative');
  });

  it('abducts day-specific residuals and propagates counterfactual interventions accurately', () => {
    const scm = fitPersonalSCM(graph, observations, 0.01);
    // Observed bad day with a personal +0.5 exogenous focus boost
    const badDay = { sleepHours: 5, meetingCount: 6, energy: 5.0, focus: 6.4 };
    const cf = simulateCounterfactual(scm, badDay, { sleepHours: 8, meetingCount: 2 });

    // +3h sleep -> +3.6 focus; -4 meetings -> +2.4 focus => total delta ~ +6.0
    expect(cf.deltas.energy).toBeCloseTo(2.4, 1);
    expect(cf.deltas.focus).toBeCloseTo(6.0, 1);
    expect(cf.counterfactual.sleepHours).toBe(8);
    expect(cf.counterfactual.meetingCount).toBe(2);
  });
});

describe('Frontier SCM HTTP route (flag-off parity and live execution)', () => {
  afterEach(() => {
    delete process.env.FRONTIER_PERSONAL_SCM;
  });

  it('returns false immediately when FRONTIER_PERSONAL_SCM is off', async () => {
    const res = makeRes();
    expect(
      await handleFrontierScmRoutes(makeReq('POST', {}), res.res, '/api/ambient-mode/scm/analyze')
    ).toBe(false);
  });

  it('fits SCM and returns counterfactual prediction when flag is on', async () => {
    process.env.FRONTIER_PERSONAL_SCM = 'on';
    const res = makeRes();
    await handleFrontierScmRoutes(
      makeReq('POST', {
        graph: {
          variables: ['sleep', 'focus'],
          parents: { sleep: [], focus: ['sleep'] },
        },
        observations: [
          { sleep: 5, focus: 5 },
          { sleep: 7, focus: 7 },
          { sleep: 8, focus: 8 },
        ],
        targetVariable: 'focus',
        observedDay: { sleep: 5, focus: 5 },
        interventions: { sleep: 8 },
      }),
      res.res,
      '/api/ambient-mode/scm/analyze'
    );
    expect(res.status()).toBe(200);
    expect(res.body()).toMatchObject({ success: true });
  });

  it('rejects prototype-named variables and literal JSON null bodies with 400', async () => {
    process.env.FRONTIER_PERSONAL_SCM = 'on';

    const protoRes = makeRes();
    await handleFrontierScmRoutes(
      makeReq('POST', {
        graph: { variables: ['toString'], parents: {} },
        observations: [{ toString: 1 }],
      }),
      protoRes.res,
      '/api/ambient-mode/scm/analyze'
    );
    expect(protoRes.status()).toBe(400);

    const nullRes = makeRes();
    await handleFrontierScmRoutes(
      makeReq('POST', null),
      nullRes.res,
      '/api/ambient-mode/scm/analyze'
    );
    expect(nullRes.status()).toBe(400);
  });
});

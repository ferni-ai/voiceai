import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { solveLifeParetoFrontier } from '../index.js';
import { handleFrontierParetoRoutes } from '../../../servers/api/routes/frontier-pareto.js';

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

describe('Multi-Domain Life Pareto Frontier Solver & Tomorrow Pre-Compiler', () => {
  afterEach(() => {
    delete process.env.FRONTIER_PARETO_PRECOMPILER;
  });

  const graph = {
    variables: ['meetings', 'sleep', 'energy'],
    parents: {
      meetings: [],
      sleep: ['meetings'],
      energy: ['sleep', 'meetings'],
    },
  };

  const observations = Array.from({ length: 24 }, (_, i) => {
    const meetings = 2 + (i % 6);
    const sleep = 8.5 - 0.35 * meetings;
    const energy = 1 + 1.2 * sleep - 0.4 * meetings;
    return { meetings, sleep, energy };
  });

  const baseStalks = [
    { domain: 'work', state: [60], flexibility: [1] },
    { domain: 'family', state: [40], flexibility: [0] },
  ];

  const edges = [
    {
      id: 'weekly-time',
      label: 'weekly time budget',
      sourceDomain: 'work',
      targetDomain: 'family',
      sourceMap: [[1]],
      targetMap: [[1]],
      offset: [85],
      mode: 'upper_bound' as const,
    },
  ];

  it('filters dominated options, resolves sheaf collisions via SCM counterfactuals, and compiles tomorrow brief', () => {
    const solution = solveLifeParetoFrontier({
      graph,
      observations,
      tomorrowPlan: { meetings: 7, sleep: 6, energy: 5.4 },
      targetVariable: 'energy',
      stalks: baseStalks,
      edges,
      candidates: [
        {
          id: 'trim-meetings',
          label: 'Trim 3 recurring syncs to reclaim focus and sleep',
          interventions: { meetings: 4 },
          disruptionCost: 0.4,
          updatedStalks: [
            { domain: 'work', state: [45], flexibility: [1] },
            { domain: 'family', state: [40], flexibility: [0] },
          ],
        },
        {
          id: 'dominated-move',
          label: 'Cancel every meeting with heavy team disruption',
          interventions: { meetings: 5 },
          disruptionCost: 3.0,
          updatedStalks: [
            { domain: 'work', state: [55], flexibility: [1] },
            { domain: 'family', state: [40], flexibility: [0] },
          ],
        },
      ],
    });

    expect(solution.baselineCoherent).toBe(false);
    expect(solution.baselineCoherenceEnergy).toBeGreaterThan(0);
    expect(solution.paretoFrontier).toHaveLength(1);
    expect(solution.recommendedMove?.id).toBe('trim-meetings');
    expect(solution.recommendedMove?.targetGain).toBeGreaterThan(1.5);
    expect(solution.recommendedMove?.coherenceGain).toBeGreaterThan(0);
    expect(solution.tomorrowBrief).toContain('Trim 3 recurring syncs');
  });

  it('preserves flag-off parity and rejects literal null and prototype variable names with 400', async () => {
    const offRes = makeRes();
    expect(
      await handleFrontierParetoRoutes(
        makeReq('POST', {}),
        offRes.res,
        '/api/ambient-mode/life-pareto'
      )
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.FRONTIER_PARETO_PRECOMPILER = 'on';

    const nullRes = makeRes();
    await handleFrontierParetoRoutes(
      makeReq('POST', null),
      nullRes.res,
      '/api/ambient-mode/life-pareto'
    );
    expect(nullRes.status()).toBe(400);

    const protoRes = makeRes();
    await handleFrontierParetoRoutes(
      makeReq('POST', {
        graph: { variables: ['toString'], parents: {} },
        observations: [{ toString: 1 }],
        tomorrowPlan: { toString: 1 },
        targetVariable: 'toString',
        stalks: baseStalks,
        edges,
        candidates: [{ id: 'c1', label: 'bad', interventions: {}, disruptionCost: 0 }],
      }),
      protoRes.res,
      '/api/ambient-mode/life-pareto'
    );
    expect(protoRes.status()).toBe(400);

    const okRes = makeRes();
    await handleFrontierParetoRoutes(
      makeReq('POST', {
        graph,
        observations,
        tomorrowPlan: { meetings: 6, sleep: 6.4, energy: 6.2 },
        targetVariable: 'energy',
        stalks: baseStalks,
        edges,
        candidates: [
          {
            id: 'trim-2',
            label: 'Drop two status syncs',
            interventions: { meetings: 4 },
            disruptionCost: 0.3,
          },
        ],
      }),
      okRes.res,
      '/api/ambient-mode/life-pareto'
    );
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({
      success: true,
      solution: { recommendedMove: { id: 'trim-2' } },
    });
  });
});

import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  embedConceptHierarchy,
  evaluateSheafCoherence,
  mobiusAdd,
  poincareDistance,
  zoomHyperbolicConcepts,
} from '../index.js';
import { handleFrontierOntologyRoutes } from '../../../servers/api/routes/frontier-ontology.js';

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

describe('Cellular Sheaf Coherence Engine', () => {
  it('returns zero Dirichlet energy on a globally consistent life section', () => {
    const report = evaluateSheafCoherence(
      [
        { domain: 'work', state: [45, 0.8] },
        { domain: 'health', state: [56, 0.8] },
      ],
      [
        {
          id: 'weekly-budget',
          label: 'work and sleep weekly hours budget',
          sourceDomain: 'work',
          targetDomain: 'health',
          sourceMap: [[1, 0]],
          targetMap: [[1, 0]],
          offset: [110],
          mode: 'upper_bound',
        },
        {
          id: 'priority-sync',
          label: 'stated priority alignment',
          sourceDomain: 'work',
          targetDomain: 'health',
          sourceMap: [[0, 1]],
          targetMap: [[0, 1]],
          mode: 'equality',
        },
      ]
    );

    expect(report.coherent).toBe(true);
    expect(report.totalEnergy).toBe(0);
    expect(report.obstructions.every((o) => o.severity === 'aligned')).toBe(true);
    expect(report.suggestedRebalance).toHaveLength(0);
  });

  it('localizes structural obstructions and diffuses only flexible coordinates', () => {
    const report = evaluateSheafCoherence(
      [
        { domain: 'work', state: [70, 0.9], flexibility: [1, 0] },
        { domain: 'health', state: [56, 0.9], flexibility: [0, 0] },
      ],
      [
        {
          id: 'sleep-vs-work',
          label: 'weekly work and sleep cap',
          sourceDomain: 'work',
          targetDomain: 'health',
          sourceMap: [[1, 0]],
          targetMap: [[1, 0]],
          offset: [112],
          mode: 'upper_bound',
        },
      ]
    );

    expect(report.coherent).toBe(false);
    expect(report.totalEnergy).toBeCloseTo(196, 4); // (70 + 56 - 112)^2 = 14^2 = 196
    expect(report.obstructions[0]?.edgeId).toBe('sleep-vs-work');
    expect(report.obstructions[0]?.severity).toBe('obstruction');

    // Health was fixed (flexibility=0), so rebalance only lowers flexible work hours.
    expect(report.suggestedRebalance).toHaveLength(1);
    expect(report.suggestedRebalance[0]?.domain).toBe('work');
    expect(report.suggestedRebalance[0]?.delta[0]).toBeLessThan(0);
    expect(report.suggestedRebalance[0]?.projectedState[0]).toBeCloseTo(56, 0);
  });
});

describe('Poincaré Ball Hyperbolic Concept Lattice', () => {
  it('satisfies metric axioms (symmetry, identity, triangle inequality) and Möbius identity', () => {
    const a = [0.2, 0.3];
    const b = [-0.4, 0.5];
    const c = [0.1, -0.6];

    expect(poincareDistance(a, a)).toBe(0);
    expect(poincareDistance(a, b)).toBeCloseTo(poincareDistance(b, a), 8);
    expect(poincareDistance(a, c)).toBeLessThanOrEqual(
      poincareDistance(a, b) + poincareDistance(b, c) + 1e-9
    );

    // Möbius addition with zero is identity and stays inside the open unit ball.
    expect(mobiusAdd(a, [0, 0])).toEqual(a);
    const shifted = mobiusAdd([0.8, 0.5], [0.7, 0.6]);
    expect(Math.hypot(shifted[0] ?? 0, shifted[1] ?? 0)).toBeLessThan(1);
  });

  it('embeds hierarchy radially (core < mid < surface) and zooms cleanly by abstraction band', () => {
    const embedded = embedConceptHierarchy([
      { id: 'c_health', label: 'Longevity', parentId: null, domain: 'health' },
      { id: 'c_sleep', label: 'Sleep Quality', parentId: 'c_health', domain: 'health' },
      { id: 'c_bedtime', label: '10pm Wind Down', parentId: 'c_sleep', domain: 'health' },
      { id: 'c_tue_scroll', label: 'Late Tuesday Scroll', parentId: 'c_bedtime', domain: 'health' },
      { id: 'c_work', label: 'Company Mission', parentId: null, domain: 'work' },
    ]);

    const root = embedded.find((e) => e.id === 'c_health')!;
    const leaf = embedded.find((e) => e.id === 'c_tue_scroll')!;
    expect(root.band).toBe('core');
    expect(leaf.band).toBe('surface');
    expect(root.radius).toBeLessThan(leaf.radius);
    expect(leaf.ancestorPath).toEqual(['c_health', 'c_sleep', 'c_bedtime']);

    const coreZoom = zoomHyperbolicConcepts(embedded, 'c_tue_scroll', { band: 'core' });
    expect(coreZoom[0]?.concept.id).toBe('c_health');
    expect(coreZoom.every((m) => m.concept.band === 'core')).toBe(true);
  });
});

describe('Frontier Ontology HTTP routes (flag-off parity and live execution)', () => {
  afterEach(() => {
    delete process.env.FRONTIER_SHEAF_COHERENCE;
  });

  it('returns false immediately (byte-identical off behavior) when FRONTIER_SHEAF_COHERENCE is off', async () => {
    const res = makeRes();
    const handled = await handleFrontierOntologyRoutes(
      makeReq('POST', {}),
      res.res,
      'sheaf-coherence'
    );
    expect(handled).toBe(false);
    expect(res.status()).toBe(0);
  });

  it('evaluates sheaf coherence and hyperbolic zoom when flag is on and rejects malformed input', async () => {
    process.env.FRONTIER_SHEAF_COHERENCE = 'on';

    const badRes = makeRes();
    await handleFrontierOntologyRoutes(
      makeReq('POST', { stalks: [] }),
      badRes.res,
      'sheaf-coherence'
    );
    expect(badRes.status()).toBe(400);

    const sheafRes = makeRes();
    await handleFrontierOntologyRoutes(
      makeReq('POST', {
        stalks: [
          { domain: 'work', state: [60], flexibility: [1] },
          { domain: 'family', state: [40], flexibility: [0] },
        ],
        edges: [
          {
            id: 'e1',
            label: 'weekly time',
            sourceDomain: 'work',
            targetDomain: 'family',
            sourceMap: [[1]],
            targetMap: [[1]],
            offset: [85],
            mode: 'upper_bound',
          },
        ],
      }),
      sheafRes.res,
      'sheaf-coherence'
    );
    expect(sheafRes.status()).toBe(200);
    expect(sheafRes.body()).toMatchObject({
      success: true,
      report: { coherent: false, totalEnergy: 225 },
    });

    const zoomRes = makeRes();
    await handleFrontierOntologyRoutes(
      makeReq('POST', {
        concepts: [
          { id: 'root', label: 'Core Value' },
          { id: 'child', label: 'Weekly Habit', parentId: 'root' },
        ],
        focalConceptId: 'child',
        mobiusShift: [0.1, 0],
      }),
      zoomRes.res,
      'hyperbolic-zoom'
    );
    expect(zoomRes.status()).toBe(200);
    expect(zoomRes.body()).toMatchObject({
      success: true,
      embeddedCount: 2,
    });

    const nullRes = makeRes();
    await handleFrontierOntologyRoutes(makeReq('POST', null), nullRes.res, 'sheaf-coherence');
    expect(nullRes.status()).toBe(400);
  });
});

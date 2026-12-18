import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async () => ({ userId: 'uid-wisdom-1', isAdmin: false })),
}));

import {
  evaluateProspectiveTriggers,
  runSpreadingActivation,
  surfaceRelevantLessons,
  synthesizeDecisionWisdom,
} from '../index.js';
import { handleFrontierWisdomRoutes } from '../../../servers/api/routes/frontier-wisdom.js';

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

describe('Hypergraph Spreading Activation', () => {
  it('propagates energy across 2-hop hyperedges to surface non-lexical associations', () => {
    const activated = runSpreadingActivation(
      [
        {
          id: 'he_q4_launch',
          label: 'Q4 Launch Dinner',
          nodeIds: ['person_maya', 'project_atlas', 'place_kyoto'],
          confidence: 0.95,
          affectIntensity: 0.8,
        },
        {
          id: 'he_supplier_risk',
          label: 'Atlas Vendor Delay',
          nodeIds: ['project_atlas', 'vendor_kestrel', 'goal_margin'],
          confidence: 0.9,
          affectIntensity: 0.6,
        },
      ],
      { person_maya: 1.0 },
      { hops: 3 }
    );

    const ids = activated.map((a) => a.nodeId);
    expect(ids).toContain('project_atlas');
    // 2 hops away from person_maya with zero shared lexical tokens:
    expect(ids).toContain('vendor_kestrel');
    const vendor = activated.find((a) => a.nodeId === 'vendor_kestrel');
    expect(vendor?.minHops).toBe(2);
    expect(vendor?.viaHyperedges).toContain('he_supplier_risk');
  });
});

describe('Prospective Memory & 30/90/365-Day Decision Wisdom Ledger', () => {
  it('fires armed prospective intentions on matching person/location and ignores fired/expired ones', () => {
    const now = 1_765_900_000_000;
    const triggered = evaluateProspectiveTriggers(
      [
        {
          id: 'int_maya',
          prompt: 'Ask Maya how her mom is recovering after surgery',
          personIds: ['person_maya'],
          status: 'armed',
        },
        {
          id: 'int_already_fired',
          prompt: 'Already asked last week',
          personIds: ['person_maya'],
          status: 'fired',
        },
        {
          id: 'int_expired',
          prompt: 'Expired reminder',
          personIds: ['person_maya'],
          status: 'armed',
          expiresAtMs: now - 1000,
        },
      ],
      { personIds: ['person_maya'], nowMs: now }
    );

    expect(triggered).toHaveLength(1);
    expect(triggered[0]?.id).toBe('int_maya');
    expect(triggered[0]?.matchedOn).toContain('person:person_maya');
  });

  it('distills 90/365-day outcomes into personal rules and prioritizes regret-prevention on matching decisions', () => {
    const lessons = synthesizeDecisionWisdom([
      {
        decisionId: 'dec_hire_1',
        domain: 'hiring',
        contextTags: ['exec_hire', 'rushed_close', 'backchannel'],
        predictedOutcome: 0.8,
        realizedOutcome: -0.7,
        horizonDays: 365,
        personalRule: 'Never skip two independent backchannel references on an executive hire.',
        reviewedAtMs: 1_765_900_000_000,
      },
      {
        decisionId: 'dec_travel_1',
        domain: 'travel',
        contextTags: ['flight', 'morning'],
        predictedOutcome: 0.5,
        realizedOutcome: 0.7,
        horizonDays: 30,
        personalRule: 'Book direct morning flights before client offsites.',
        reviewedAtMs: 1_765_900_000_000,
      },
    ]);

    expect(lessons[0]?.outcomeClass).toBe('regret_lesson');
    expect(lessons[0]?.calibrationError).toBeCloseTo(1.5, 4);

    const surfaced = surfaceRelevantLessons(lessons, {
      domain: 'hiring',
      contextTags: ['exec_hire', 'rushed_close'],
    });
    expect(surfaced).toHaveLength(1);
    expect(surfaced[0]?.decisionId).toBe('dec_hire_1');
    expect(surfaced[0]?.personalRule).toContain('backchannel references');
  });
});

describe('Frontier Wisdom HTTP routes (flag-off parity and live execution)', () => {
  afterEach(() => {
    delete process.env.FRONTIER_PROSPECTIVE_WISDOM;
  });

  it('returns false immediately when FRONTIER_PROSPECTIVE_WISDOM is off', async () => {
    const res = makeRes();
    expect(
      await handleFrontierWisdomRoutes(makeReq('POST', {}), res.res, '/api/frontier/wisdom/spread')
    ).toBe(false);
  });

  it('serves spreading activation and prospective wisdom endpoints when flag is on', async () => {
    process.env.FRONTIER_PROSPECTIVE_WISDOM = 'on';

    const spreadRes = makeRes();
    await handleFrontierWisdomRoutes(
      makeReq('POST', {
        hyperedges: [{ id: 'e1', label: 'Team Sync', nodeIds: ['a', 'b'], confidence: 0.9 }],
        seedEnergies: { a: 1 },
      }),
      spreadRes.res,
      '/api/frontier/wisdom/spread'
    );
    expect(spreadRes.status()).toBe(200);
    expect(spreadRes.body()).toMatchObject({ success: true });

    const wisdomRes = makeRes();
    await handleFrontierWisdomRoutes(
      makeReq('POST', {
        intentions: [
          { id: 'i1', prompt: 'Check in with Sam', personIds: ['sam'], status: 'armed' },
        ],
        cue: { personIds: ['sam'] },
        decisionRecords: [],
      }),
      wisdomRes.res,
      '/api/frontier/wisdom/prospective'
    );
    expect(wisdomRes.status()).toBe(200);
    expect(wisdomRes.body()).toMatchObject({ success: true });
  });

  it('returns 400 when a literal JSON null body is posted with flag on', async () => {
    process.env.FRONTIER_PROSPECTIVE_WISDOM = 'on';
    const nullRes = makeRes();
    await handleFrontierWisdomRoutes(
      makeReq('POST', null),
      nullRes.res,
      '/api/frontier/wisdom/spread'
    );
    expect(nullRes.status()).toBe(400);
  });
});

import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authMiddleware from '../../../api/auth-middleware.js';
import * as bgHold from '../../../utils/minor-care-background-hold.js';
import { handleSentientOnlineLoopRoutes } from '../../../servers/api/routes/sentient-online-loop.js';
import {
  evaluateFrontierRolloutStatus,
  recordOnlineCausalOutcome,
} from '../online-causal-learner.js';

function createMockFirestore(): {
  db: Firestore;
  store: Map<string, Record<string, unknown>>;
} {
  const store = new Map<string, Record<string, unknown>>();
  const makeDoc = (path: string) => ({
    collection: (sub: string) => ({
      doc: (id: string) => makeDoc(`${path}/${sub}/${id}`),
    }),
    get: async () => ({
      exists: store.has(path),
      data: () => store.get(path),
    }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (store.get(path) ?? {}) : {};
      store.set(path, { ...prev, ...data });
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDoc(`${name}/${id}`),
    }),
  } as unknown as Firestore;
  return { db, store };
}

function makeReq(method: string, body?: unknown): IncomingMessage {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const stream = Readable.from(chunks) as unknown as IncomingMessage;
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

describe('Sentient Mind S1 — Online Causal Learner & Rollout Control Plane', () => {
  afterEach(() => {
    delete process.env.SENTIENT_ONLINE_CAUSAL_LOOP;
    vi.restoreAllMocks();
  });

  it('maintains byte-identical flag-off parity and enforces auth + userId match when on', async () => {
    const offRes = makeRes();
    expect(
      await handleSentientOnlineLoopRoutes(
        makeReq('GET'),
        offRes.res,
        '/api/agents/sentient/rollout-status'
      )
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.SENTIENT_ONLINE_CAUSAL_LOOP = 'on';
    vi.spyOn(authMiddleware, 'requireAuth').mockResolvedValue({
      userId: 'u_authed',
      email: 'u@example.com',
    } as never);

    const statusRes = makeRes();
    expect(
      await handleSentientOnlineLoopRoutes(
        makeReq('GET'),
        statusRes.res,
        '/api/agents/sentient/rollout-status'
      )
    ).toBe(true);
    expect(statusRes.status()).toBe(200);
    const payload = statusRes.body() as {
      success: boolean;
      rollout: { totalFlags: number; flags: Array<{ name: string }> };
    };
    expect(payload.success).toBe(true);
    expect(payload.rollout.totalFlags).toBeGreaterThanOrEqual(10);
    expect(payload.rollout.flags.some((f) => f.name === 'SENTIENT_ONLINE_CAUSAL_LOOP')).toBe(true);

    // Rejects mismatched body userId
    const mismatchRes = makeRes();
    await handleSentientOnlineLoopRoutes(
      makeReq('POST', {
        userId: 'u_other',
        styleArm: 'micro_action',
        actionSent: 1,
        propensity: 0.5,
        stateScore: 0.7,
        outcomeDelta: 0.3,
      }),
      mismatchRes.res,
      '/api/agents/sentient/outcome'
    );
    expect(mismatchRes.status()).toBe(403);
  });

  it('adapts persisted styleUplift & WCLS excursion from real outcomes and fails closed for minors', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockImplementation(async (uid) => uid === 'u_minor');
    const { db, store } = createMockFirestore();

    // Minor account fails closed with zero writes
    const minorRes = await recordOnlineCausalOutcome(
      'u_minor',
      {
        styleArm: 'micro_action',
        actionSent: 1,
        propensity: 0.5,
        stateScore: 0.8,
        outcomeDelta: -0.4,
      },
      db
    );
    expect(minorRes.skippedMinorHold).toBe(true);
    expect(minorRes.persisted).toBe(false);
    expect(store.size).toBe(0);

    // Feed 6 realistic outcomes where nudging hurts (-0.35) and silence helps (+0.25)
    const samples: Array<{ actionSent: 0 | 1; outcomeDelta: number }> = [
      { actionSent: 1, outcomeDelta: -0.35 },
      { actionSent: 0, outcomeDelta: 0.25 },
      { actionSent: 1, outcomeDelta: -0.3 },
      { actionSent: 0, outcomeDelta: 0.2 },
      { actionSent: 1, outcomeDelta: -0.4 },
      { actionSent: 0, outcomeDelta: 0.3 },
    ];
    let last = await recordOnlineCausalOutcome(
      'u_adult',
      {
        styleArm: 'micro_action',
        actionSent: samples[0]!.actionSent,
        propensity: 0.5,
        stateScore: 0.8,
        outcomeDelta: samples[0]!.outcomeDelta,
        observedEnergy: 0.3,
        observedStress: 0.85,
      },
      db
    );
    for (const s of samples.slice(1)) {
      last = await recordOnlineCausalOutcome(
        'u_adult',
        {
          styleArm: 'micro_action',
          actionSent: s.actionSent,
          propensity: 0.5,
          stateScore: 0.8,
          outcomeDelta: s.outcomeDelta,
        },
        db
      );
    }

    expect(last.persisted).toBe(true);
    expect(last.sampleCount).toBe(6);
    expect(last.wclsExcursionEffect).not.toBeNull();
    expect(last.wclsExcursionEffect!).toBeLessThan(-0.1);
    expect(store.has('bogle_users/u_adult/frontier_cognitive/online_outcomes')).toBe(true);
    expect(store.has('bogle_users/u_adult/frontier_cognitive/state')).toBe(true);
  });

  it('blocks rollout promotion when WCLS excursion or Human-Agency Index regresses', () => {
    const blocked = evaluateFrontierRolloutStatus(
      { FRONTIER_COGNITIVE_LOOP: 'shadow', SENTIENT_ONLINE_CAUSAL_LOOP: 'canary' },
      {
        shadowSamples: 12,
        wclsExcursionEffect: -0.08,
        agencySignals: {
          independentDecisionsCount: 1,
          realWorldFollowThroughRate: 0.3,
          calmEnergyScore: 0.3,
          humanConnectionRatio: 0.2,
          reassuranceLoopCount: 9,
          unsolicitedCheckInDependency: 0.8,
        },
      }
    );
    expect(blocked.promotionGate?.eligible).toBe(false);
    expect(blocked.promotionGate?.reasons.length).toBeGreaterThanOrEqual(2);
    expect(blocked.stageCounts.shadow).toBeGreaterThanOrEqual(1);
    expect(blocked.stageCounts.canary).toBeGreaterThanOrEqual(1);

    const ready = evaluateFrontierRolloutStatus(
      {},
      {
        shadowSamples: 60,
        wclsExcursionEffect: 0.14,
        agencySignals: {
          independentDecisionsCount: 8,
          realWorldFollowThroughRate: 0.85,
          calmEnergyScore: 0.78,
          humanConnectionRatio: 0.8,
          reassuranceLoopCount: 0,
          unsolicitedCheckInDependency: 0.1,
        },
      }
    );
    expect(ready.promotionGate?.eligible).toBe(true);
    expect(ready.promotionGate?.reasons).toEqual([]);
  });
});

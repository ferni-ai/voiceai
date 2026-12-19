import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authMiddleware from '../../../api/auth-middleware.js';
import * as firestoreUtils from '../../../utils/firestore-utils.js';
import * as bgHold from '../../../utils/minor-care-background-hold.js';
import { handleSentientOnlineLoopRoutes } from '../../../servers/api/routes/sentient-online-loop.js';
import { loadUserCognitiveState } from '../../cognitive-loop/index.js';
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

function makeReq(method: string, body?: unknown, url?: string): IncomingMessage {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const stream = Readable.from(chunks) as unknown as IncomingMessage;
  stream.method = method;
  stream.headers = {};
  if (url) stream.url = url;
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

  it('maintains flag-off parity, enforces unmocked admin auth, validates payloads, and serves live gates', async () => {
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

    // Unmocked requireAdmin rejects unauthenticated callers with 401
    const unauthRes = makeRes();
    await handleSentientOnlineLoopRoutes(
      makeReq('GET'),
      unauthRes.res,
      '/api/agents/sentient/rollout-status'
    );
    expect(unauthRes.status()).toBe(401);

    vi.spyOn(authMiddleware, 'requireAdmin').mockResolvedValue({
      userId: 'admin_1',
      email: 'admin@example.com',
      isAdmin: true,
    } as never);
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db } = createMockFirestore();
    vi.spyOn(firestoreUtils, 'getFirestoreDb').mockReturnValue(db);

    const statusRes = makeRes();
    expect(
      await handleSentientOnlineLoopRoutes(
        makeReq('GET', undefined, '/api/agents/sentient/rollout-status?userId=u_target'),
        statusRes.res,
        '/api/agents/sentient/rollout-status'
      )
    ).toBe(true);
    expect(statusRes.status()).toBe(200);
    const payload = statusRes.body() as {
      success: boolean;
      rollout: {
        totalFlags: number;
        flags: Array<Record<string, unknown>>;
        promotionGate?: { eligible: boolean };
      };
    };
    expect(payload.success).toBe(true);
    expect(payload.rollout.totalFlags).toBeGreaterThanOrEqual(10);
    expect(payload.rollout.flags[0]).not.toHaveProperty('rawValue');
    expect(payload.rollout.promotionGate).toBeDefined();

    // Out-of-range payload returns 400
    const badRes = makeRes();
    await handleSentientOnlineLoopRoutes(
      makeReq('POST', {
        userId: 'u_target',
        styleArm: 'micro_action',
        actionSent: 1,
        propensity: 5.0,
        stateScore: 0.7,
        outcomeDelta: 0.3,
      }),
      badRes.res,
      '/api/agents/sentient/outcome'
    );
    expect(badRes.status()).toBe(400);

    // Valid admin POST returns 200 and computes Human-Agency report when signals provided
    const okRes = makeRes();
    await handleSentientOnlineLoopRoutes(
      makeReq('POST', {
        userId: 'u_target',
        styleArm: 'micro_action',
        actionSent: 1,
        propensity: 0.5,
        stateScore: 0.7,
        outcomeDelta: 0.4,
        observedStress: 0.85,
        agencySignals: {
          independentDecisionsCount: 6,
          realWorldFollowThroughRate: 0.8,
          calmEnergyScore: 0.75,
          humanConnectionRatio: 0.7,
          reassuranceLoopCount: 0,
          unsolicitedCheckInDependency: 0.1,
        },
      }),
      okRes.res,
      '/api/agents/sentient/outcome'
    );
    expect(okRes.status()).toBe(200);
    const okBody = okRes.body() as {
      result: { persisted: boolean; humanAgency?: { agencyScore: number } };
    };
    expect(okBody.result.persisted).toBe(true);
    expect(okBody.result.humanAgency?.agencyScore).toBeGreaterThan(0.5);
  });

  it('adapts persisted styleUplift & fastState.stress from outcomes and fails closed for minors', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockImplementation(async (uid) => uid === 'u_minor');
    const { db, store } = createMockFirestore();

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

    const samples: Array<{ actionSent: 0 | 1; outcomeDelta: number }> = [
      { actionSent: 1, outcomeDelta: -0.35 },
      { actionSent: 0, outcomeDelta: 0.25 },
      { actionSent: 1, outcomeDelta: -0.3 },
      { actionSent: 0, outcomeDelta: 0.2 },
      { actionSent: 1, outcomeDelta: -0.4 },
      { actionSent: 0, outcomeDelta: 0.3 },
    ];
    const beforeState = await loadUserCognitiveState('u_adult', db);
    const upliftBefore = beforeState.styleUplift.micro_action;
    const stressBefore = beforeState.fastState.stress;

    let last = await recordOnlineCausalOutcome(
      'u_adult',
      {
        styleArm: 'micro_action',
        actionSent: samples[0]!.actionSent,
        propensity: 0.5,
        stateScore: 0.8,
        outcomeDelta: samples[0]!.outcomeDelta,
        observedEnergy: 0.3,
        observedStress: 0.9,
      },
      db
    );
    const afterFirstState = store.get('bogle_users/u_adult/frontier_cognitive/state') as {
      styleUplift: Record<string, number>;
      fastState: { stress: number };
    };
    const upliftAfterFirst = afterFirstState.styleUplift.micro_action!;
    expect(upliftAfterFirst).toBeLessThan(upliftBefore);
    expect(afterFirstState.fastState.stress).toBeGreaterThan(stressBefore);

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
    const finalState = store.get('bogle_users/u_adult/frontier_cognitive/state') as {
      styleUplift: Record<string, number>;
    };
    expect(last.persisted).toBe(true);
    expect(last.sampleCount).toBe(6);
    expect(last.wclsExcursionEffect!).toBeLessThan(-0.1);
    expect(finalState.styleUplift.micro_action!).toBe(last.updatedStyleUplift);
    expect(finalState.styleUplift.micro_action!).not.toBe(upliftAfterFirst);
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
    expect(blocked.flags[0]).not.toHaveProperty('rawValue');
  });
});

import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it } from 'vitest';
import { loadUserCognitiveState, saveUserCognitiveState } from '../cognitive-store.js';
import { applyOvernightLoopConsolidation, buildFrontierTurnDirective } from '../live-loop.js';
import { handleFrontierLoopRoutes } from '../../../servers/api/routes/frontier-loop.js';

function createMockFirestore(): { db: Firestore; store: Map<string, Record<string, unknown>> } {
  const store = new Map<string, Record<string, unknown>>();
  const makeDoc = (path: string) => ({
    collection: (sub: string) => ({
      doc: (id: string) => makeDoc(`${path}/${sub}/${id}`),
    }),
    get: async () => ({
      exists: store.has(path),
      data: () => store.get(path),
    }),
    set: async (data: Record<string, unknown>) => {
      store.set(path, { ...data });
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDoc(`${name}/${id}`),
    }),
  } as unknown as Firestore;
  return { db, store };
}

function makeMockReq(method: string, body?: unknown): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = { 'content-type': 'application/json' };
  req.socket = { remoteAddress: '127.0.0.1' } as IncomingMessage['socket'];
  if (body !== undefined) {
    void Promise.resolve().then(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
    });
  }
  return req;
}

function makeMockRes(): { res: ServerResponse; status: () => number; body: () => string } {
  let code = 0;
  let payload = '';
  const res = {
    writeHead(statusCode: number) {
      code = statusCode;
      return res;
    },
    end(chunk?: string) {
      if (chunk) payload += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => payload };
}

describe('Frontier 2027 Cognitive Store & Live Loop', () => {
  const originalFlag = process.env.FRONTIER_COGNITIVE_LOOP;

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.FRONTIER_COGNITIVE_LOOP;
    } else {
      process.env.FRONTIER_COGNITIVE_LOOP = originalFlag;
    }
  });

  it('persists and reloads user cognitive state under bogle_users/{uid}/frontier_cognitive/state and rejects invalid userIds', async () => {
    const { db, store } = createMockFirestore();
    const initial = await loadUserCognitiveState('user_alpha_1', db);
    expect(initial.userId).toBe('user_alpha_1');
    expect(initial.playbooks).toHaveLength(0);

    const updated = {
      ...initial,
      playbooks: [
        {
          id: 'pb-sleep',
          trigger: 'late caffeine evening',
          rule: 'Switch to herbal tea after 2pm to protect morning clarity.',
          confidence: 0.88,
        },
      ],
    };
    const saved = await saveUserCognitiveState(updated, db);
    expect(saved.persisted).toBe(true);
    expect(store.has('bogle_users/user_alpha_1/frontier_cognitive/state')).toBe(true);

    const reloaded = await loadUserCognitiveState('user_alpha_1', db);
    expect(reloaded.playbooks).toHaveLength(1);
    expect(reloaded.playbooks[0]?.id).toBe('pb-sleep');

    await expect(loadUserCognitiveState('../escape', db)).rejects.toThrow(/Invalid userId/);
    await expect(saveUserCognitiveState({ ...initial, userId: 'bad/path' }, db)).rejects.toThrow(
      /Invalid userId/
    );
  });

  it('activates restraint under high overload and suppresses non-urgent intentions', async () => {
    const state = await loadUserCognitiveState('user_beta', null);
    state.cautions = ['Never pile on extra checklist items during high stress.'];
    state.intentions = [
      {
        id: 'int-budget',
        cueKeywords: ['budget'],
        prompt: 'Remember to review the Q1 budget spreadsheet.',
        expiresAtIso: '2026-12-30T00:00:00Z',
        priority: 0.9,
      },
    ];
    state.playbooks = [
      {
        id: 'pb-overload',
        trigger: 'overwhelmed deadline sprint',
        rule: 'Pick one essential thing and defer the rest until tomorrow.',
        confidence: 0.9,
      },
    ];

    const overloaded = buildFrontierTurnDirective(state, {
      utteranceText: 'I am overwhelmed with this budget deadline sprint',
      observedEnergy: 0.2,
      observedStress: 0.9,
      observedCognitiveLoad: 0.85,
      nowIso: '2026-12-17T12:00:00Z',
    });

    expect(overloaded.restraintActive).toBe(true);
    expect(overloaded.selectedStyle).toBe('intentional_silence');
    expect(overloaded.matchedIntentions).toHaveLength(0);
    expect(overloaded.matchedPlaybooks).toHaveLength(1);
    expect(overloaded.promptDirective).toContain('Protect their bandwidth');
    expect(overloaded.promptDirective).toContain('Avoid:');

    const calm = buildFrontierTurnDirective(state, {
      utteranceText: 'Ready to look at the budget plan this morning',
      observedEnergy: 0.85,
      observedStress: 0.2,
      observedCognitiveLoad: 0.25,
      nowIso: '2026-12-17T12:00:00Z',
    });
    expect(calm.restraintActive).toBe(false);
    expect(calm.selectedStyle).toBe('micro_action');
    expect(calm.matchedIntentions).toHaveLength(1);
    expect(calm.promptDirective).toContain('Timely reminder:');
  });

  it('runs overnight consolidation updating slow/fast beliefs, uplift, and pruning expired intentions', async () => {
    const state = await loadUserCognitiveState('user_gamma', null);
    state.fastState.stress = 0.62;
    state.fastState.energy = 0.35;
    state.intentions = [
      {
        id: 'int-expired',
        cueKeywords: ['dentist'],
        prompt: 'Confirm dentist appointment.',
        expiresAtIso: '2026-12-16T12:00:00Z',
        priority: 0.7,
      },
      {
        id: 'int-active',
        cueKeywords: ['board'],
        prompt: 'Bring the two-slide board summary.',
        expiresAtIso: '2026-12-25T00:00:00Z',
        priority: 0.85,
      },
    ];

    const result = applyOvernightLoopConsolidation(state, {
      nowIso: '2026-12-17T03:00:00Z',
      observedDayEnergy: 0.2,
      observedDayStress: 0.9,
      observedDayCognitiveLoad: 0.85,
      styleFeedback: { socratic_question: 0.8, micro_action: -0.4 },
      newDecisionRules: [
        {
          id: 'dr-hiring',
          domain: 'career',
          lesson: 'Never rush a key hire during a high-stress launch week.',
          horizonDays: 365,
          regretRisk: 0.9,
        },
      ],
    });

    expect(result.expiredIntentionsPruned).toBe(1);
    expect(result.updatedState.intentions).toHaveLength(1);
    expect(result.updatedState.intentions[0]?.id).toBe('int-active');
    expect(result.updatedState.lastSleepRunIso).toBe('2026-12-17T03:00:00Z');
    expect(result.updatedState.fastState.stress).toBeGreaterThan(
      result.updatedState.slowBaseline.stress
    );
    expect(result.updatedState.styleUplift.socratic_question).toBeGreaterThan(
      result.updatedState.styleUplift.micro_action
    );
    expect(result.nextDayBrief).toContain('protect recovery blocks');
  });

  it('preserves byte-identical flag-off parity on cognitive loop endpoints', async () => {
    delete process.env.FRONTIER_COGNITIVE_LOOP;
    const req = makeMockReq('POST', { utteranceText: 'hello' });
    const mockRes = makeMockRes();
    const handled = await handleFrontierLoopRoutes(
      req,
      mockRes.res,
      '/api/agents/cognitive-loop/directive'
    );
    expect(handled).toBe(false);
    expect(mockRes.status()).toBe(0);
  });
});

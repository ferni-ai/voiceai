import type { Firestore } from '@google-cloud/firestore';
import type { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frontierTurnHint } from '../../../agents/personas/frontier-turn-directive.js';
import { styleFor } from '../../../agents/personas/turn-request-style.js';
import { supportHeld } from '../../../agents/personas/turn-candor.js';
import * as cognitiveLoop from '../../../services/cognitive-loop/index.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { minorCareNote, resetMinorCare } from '../../../utils/minor-care.js';
import { runNightlyFrontierConsolidation } from '../frontier-sleep-hook.js';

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

function makeChatCtx(userMessages: string[]): llm.ChatContext {
  return {
    items: userMessages.map((textContent) => ({
      type: 'message',
      role: 'user',
      textContent,
    })),
  } as unknown as llm.ChatContext;
}

const SAMPLE_STATE = {
  schemaVersion: 1 as const,
  userId: 'user_voice_style',
  updatedAtIso: '2026-12-18T00:00:00Z',
  lastSleepRunIso: '2026-12-18T00:00:00Z',
  slowBaseline: { energy: 0.6, stress: 0.4, cognitiveLoad: 0.4 },
  fastState: { energy: 0.2, stress: 0.9, cognitiveLoad: 0.85 },
  styleUplift: {
    socratic_question: 0.4,
    direct_reframe: 0.1,
    micro_action: 0.2,
    warm_validation: 0.1,
    intentional_silence: 0.2,
  },
  playbooks: [
    {
      id: 'pb-sprint',
      trigger: 'deadline sprint overwhelmed',
      rule: 'Pick one essential item and defer the rest until tomorrow.',
      confidence: 0.9,
    },
  ],
  cautions: ['Do not add extra checklist items during high stress.'],
  intentions: [],
  decisionRules: [],
  nextDayBrief: null,
};

async function flushMicrotasks(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 10);
  });
}

describe('Frontier 2027 Live Voice Turn & Overnight Consolidation Wiring', () => {
  const prevEnv = {
    FRONTIER_COGNITIVE_LOOP: process.env.FRONTIER_COGNITIVE_LOOP,
    TURN_SHAPE: process.env.TURN_SHAPE,
    CANDOR: process.env.CANDOR,
    MINOR_CARE: process.env.MINOR_CARE,
  };

  afterEach(() => {
    vi.restoreAllMocks();
    resetCrisisCallRisk();
    resetMinorCare();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('returns empty string when FRONTIER_COGNITIVE_LOOP is off, careful, or minor-held', () => {
    const session = {
      userData: { userId: 'user_voice_1', services: { sessionId: 'sess-minor-1' } },
    };
    expect(frontierTurnHint(session, 'Ready to plan my morning', undefined, {})).toBe('');
    expect(
      frontierTurnHint(
        session,
        'I need help right now',
        { careful: true },
        { FRONTIER_COGNITIVE_LOOP: 'on' }
      )
    ).toBe('');

    // Trigger real minor-care hold on the session and verify fail-closed suppression
    minorCareNote('sess-minor-1', "I'm 14 years old and in middle school", {
      careful: false,
    });
    expect(
      frontierTurnHint(session, 'Help me plan my week', undefined, {
        FRONTIER_COGNITIVE_LOOP: 'on',
        MINOR_CARE: 'on',
      })
    ).toBe('');
    expect(
      frontierTurnHint(
        { userData: { userId: 'user_voice_1', minorHeld: true } },
        'Help me plan my week',
        undefined,
        { FRONTIER_COGNITIVE_LOOP: 'on' }
      )
    ).toBe('');
  });

  it('preloads cognitive state non-blockingly on turn 1, emits on turn 2, and caches preload failure', async () => {
    const { db, store } = createMockFirestore();
    store.set('bogle_users/user_voice_2/frontier_cognitive/state', {
      ...SAMPLE_STATE,
      userId: 'user_voice_2',
    });

    const session = { userData: { userId: 'user_voice_2' } };
    const env = { FRONTIER_COGNITIVE_LOOP: 'on' };

    expect(
      frontierTurnHint(
        session,
        'I feel overwhelmed by this deadline sprint',
        { dbOverride: db },
        env
      )
    ).toBe('');

    await flushMicrotasks();

    const hint = frontierTurnHint(
      session,
      'This deadline sprint is still overwhelming',
      { dbOverride: db },
      env
    );
    expect(hint).toContain('Protect their bandwidth');
    expect(hint).toContain('Pick one essential item');

    // Failed preload caches failure instead of retrying Firestore on every turn
    const failSpy = vi
      .spyOn(cognitiveLoop, 'loadUserCognitiveState')
      .mockRejectedValue(new Error('firestore unavailable'));
    const failingSession = { userData: { userId: 'user_voice_fail' } };
    expect(frontierTurnHint(failingSession, 'First turn', undefined, env)).toBe('');
    await flushMicrotasks();
    expect(frontierTurnHint(failingSession, 'Second turn', undefined, env)).toBe('');
    expect(failSpy).toHaveBeenCalledTimes(1);
  });

  it('wires frontierTurnHint through styleFor with byte-identical off parity and drops on crisis, support, heavy, and minor holds', async () => {
    vi.spyOn(cognitiveLoop, 'loadUserCognitiveState').mockResolvedValue(SAMPLE_STATE);
    process.env.TURN_SHAPE = 'on';
    process.env.CANDOR = 'on';
    process.env.MINOR_CARE = 'on';

    const ctx = makeChatCtx(['This deadline sprint is still overwhelming for me']);
    const offSession = {
      userData: { userId: 'user_voice_style', services: { sessionId: 's-off' } },
    };
    delete process.env.FRONTIER_COGNITIVE_LOOP;
    const baselineOff = styleFor(ctx, offSession, true);

    process.env.FRONTIER_COGNITIVE_LOOP = 'on';
    const onSession = { userData: { userId: 'user_voice_style', services: { sessionId: 's-on' } } };
    // Turn 1 starts preload
    styleFor(ctx, onSession, true);
    await flushMicrotasks();
    // Turn 2 appends frontier hint
    const withHint = styleFor(ctx, onSession, true);
    expect(withHint.text).toContain('Protect their bandwidth');
    expect(withHint.text).toContain('Pick one essential item');

    // Flag off remains byte-identical on the same loaded session
    delete process.env.FRONTIER_COGNITIVE_LOOP;
    const afterOff = styleFor(ctx, offSession, true);
    expect(afterOff.text).toBe(baselineOff.text);
    expect(afterOff.text).not.toContain('Protect their bandwidth');

    // Re-enable flag and prove every safety/care hold drops the hint inside styleFor
    process.env.FRONTIER_COGNITIVE_LOOP = 'on';

    // 1. Crisis risk hold on call
    noteCrisisRisk('s-on');
    const crisisRes = styleFor(ctx, onSession, true);
    expect(crisisRes.text).not.toContain('Protect their bandwidth');
    resetCrisisCallRisk();

    // 2. Heavy moment (grief / hard news in recent turns)
    const heavyCtx = makeChatCtx([
      'My dad died last week and I am trying to keep going',
      'This deadline sprint is still overwhelming for me',
    ]);
    const heavyRes = styleFor(heavyCtx, onSession, true);
    expect(heavyRes.text).not.toContain('Protect their bandwidth');

    // 3. Support hold (CANDOR supportFirst)
    const supportSession = {
      userData: { userId: 'user_voice_style', services: { sessionId: 's-support' } },
    };
    styleFor(ctx, supportSession, true);
    await flushMicrotasks();
    supportHeld(supportSession, 'my dad is in the hospital', true);
    const supportRes = styleFor(ctx, supportSession, true);
    expect(supportRes.text).not.toContain('Protect their bandwidth');

    // 4. Minor-held session
    minorCareNote('s-on', "I'm 15 years old and in high school", { careful: false });
    const minorRes = styleFor(ctx, onSession, true);
    expect(minorRes.text).not.toContain('Protect their bandwidth');
  });

  it('skips overnight consolidation when flag is off or user is minor-held', async () => {
    const { db, store } = createMockFirestore();
    const offRes = await runNightlyFrontierConsolidation({ userId: 'user_sleep_1' }, db, {});
    expect(offRes.ran).toBe(false);
    expect(store.size).toBe(0);

    const minorRes = await runNightlyFrontierConsolidation(
      { userId: 'user_sleep_1', minorHeld: true },
      db,
      { FRONTIER_COGNITIVE_LOOP: 'on' }
    );
    expect(minorRes.ran).toBe(false);
    expect(store.size).toBe(0);
  });

  it('distills sleep-time playbooks and persists updated state under bogle_users/{uid}/frontier_cognitive/state', async () => {
    const { db, store } = createMockFirestore();
    const result = await runNightlyFrontierConsolidation(
      {
        userId: 'user_sleep_2',
        nowIso: '2026-12-18T03:00:00Z',
        observedDayEnergy: 0.35,
        observedDayStress: 0.8,
        observedDayCognitiveLoad: 0.75,
        episodes: [
          {
            id: 'ep1',
            triggerKey: 'board-prep',
            triggerLabel: 'board prep',
            steps: ['list 3 risks', 'draft opener'],
            toneUsed: 'direct',
            outcome: 0.85,
            observedDist: { calm: 0.15, focused: 0.15, stressed: 0.7 },
            timestampMs: 1000,
          },
          {
            id: 'ep2',
            triggerKey: 'board-prep',
            triggerLabel: 'board prep',
            steps: ['list 3 risks', 'rehearse opener'],
            toneUsed: 'direct',
            outcome: 0.9,
            observedDist: { calm: 0.2, focused: 0.1, stressed: 0.7 },
            timestampMs: 2000,
          },
        ],
      },
      db,
      { FRONTIER_COGNITIVE_LOOP: 'on', FRONTIER_SLEEP_PLAYBOOKS: 'on' }
    );

    expect(result.ran).toBe(true);
    expect(result.persisted).toBe(true);
    expect(result.distilledPlaybooks).toBe(1);
    expect(result.nextDayBrief).toBeTruthy();
    expect(store.has('bogle_users/user_sleep_2/frontier_cognitive/state')).toBe(true);
  });
});

import type { Firestore } from '@google-cloud/firestore';
import { llm } from '@livekit/agents';
import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gatedReply } from '../../../agents/personas/crisis-gate.js';
import { frontierTurnHint } from '../../../agents/personas/frontier-turn-directive.js';
import { styleFor } from '../../../agents/personas/turn-request-style.js';
import { supportHeld } from '../../../agents/personas/turn-candor.js';
import * as cognitiveLoop from '../../../services/cognitive-loop/index.js';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { resetCrisisClassifierCache } from '../../../services/safety/crisis-classifier.js';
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

const DIRECTIVE_MARKERS = ['Protect their bandwidth', 'Pick one essential item'];

const itemText = (item: unknown): string => {
  const { content } = item as { content?: unknown };
  return Array.isArray(content)
    ? content.filter((c): c is string => typeof c === 'string').join(' ')
    : '';
};

/** The request the model was asked with, for one turn through the real crisis gate. */
async function gatedRequest(
  said: string,
  session: { userData: unknown }
): Promise<{ all: string; last: string }> {
  resetCrisisClassifierCache();
  const model = vi.fn(async () => new ReadableStream<unknown>({ start: (c) => c.close() }));
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: said });
  await gatedReply(ctx, session, model as never, { wrap: (s: unknown) => s } as never, {
    env: { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'live' },
    generate: async () => '{"risk":"none","subject":"self"}',
  });
  const request = (model.mock.calls[0] as unknown as [llm.ChatContext])[0];
  const texts = request.items.map(itemText);
  return { all: texts.join('\n'), last: texts[texts.length - 1] ?? '' };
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
      .spyOn(cognitiveLoop, 'loadStoredCognitiveState')
      .mockRejectedValue(new Error('firestore unavailable'));
    const failingSession = { userData: { userId: 'user_voice_fail' } };
    expect(frontierTurnHint(failingSession, 'First turn', undefined, env)).toBe('');
    await flushMicrotasks();
    expect(frontierTurnHint(failingSession, 'Second turn', undefined, env)).toBe('');
    expect(failSpy).toHaveBeenCalledTimes(1);
  });

  it('emits no directive for a user with no stored cognitive state, on any turn', async () => {
    const { db } = createMockFirestore();
    const session = { userData: { userId: 'user_voice_nodoc' } };
    const env = { FRONTIER_COGNITIVE_LOOP: 'on' };
    const said = 'Ready to plan my morning';

    expect(frontierTurnHint(session, said, { dbOverride: db }, env)).toBe('');
    await flushMicrotasks();
    // Turn 2: the default state would ask for a two-minute next step on every ordinary turn.
    expect(frontierTurnHint(session, said, { dbOverride: db }, env)).toBe('');
    expect(frontierTurnHint(session, 'Small talk about the weather', { dbOverride: db }, env)).toBe(
      ''
    );
  });

  it('a crisis-guided reply through the real gate carries no directive; the guidance with 988 stays last', async () => {
    vi.spyOn(cognitiveLoop, 'loadStoredCognitiveState').mockResolvedValue(SAMPLE_STATE);
    process.env.TURN_SHAPE = 'on';
    process.env.FRONTIER_COGNITIVE_LOOP = 'on';
    // A call with a session id (the crisis read also holds it), and one without, where the
    // crisis guide's unshaped request is the only thing keeping the directive out.
    const call = {
      userData: { userId: 'user_voice_style', services: { sessionId: 's-crisis-gate' } },
    };
    const bare = { userData: { userId: 'user_voice_style' } };
    const SPRINT = 'This deadline sprint is still overwhelming for me';
    const FRIEND_AT_RISK =
      'my friend told me she wants to kill herself and this deadline sprint is overwhelming';
    // An earlier turn preloads the stored state for each call.
    for (const session of [call, bare]) styleFor(makeChatCtx([SPRINT]), session, true);
    await flushMicrotasks();

    // Control: an ordinary turn through the same gate carries the directive.
    const ordinary = await gatedRequest(SPRINT, bare);
    for (const marker of DIRECTIVE_MARKERS) expect(ordinary.all).toContain(marker);

    // A crisis guide (a friend at risk): no directive anywhere in the request, 988 last.
    const guided = async (session: { userData: unknown }): Promise<void> => {
      const crisis = await gatedRequest(FRIEND_AT_RISK, session);
      for (const marker of DIRECTIVE_MARKERS) expect(crisis.all).not.toContain(marker);
      expect(crisis.last).toContain('988');
    };
    await guided(call);
    await guided(bare);
  });

  it('wires frontierTurnHint through styleFor with byte-identical off parity and drops on crisis, support, heavy, and minor holds', async () => {
    vi.spyOn(cognitiveLoop, 'loadStoredCognitiveState').mockResolvedValue(SAMPLE_STATE);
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

  it('skips overnight consolidation for a user with no stored state and writes nothing', async () => {
    const { db, store } = createMockFirestore();
    const result = await runNightlyFrontierConsolidation({ userId: 'user_sleep_nodoc' }, db, {
      FRONTIER_COGNITIVE_LOOP: 'on',
    });
    expect(result.ran).toBe(false);
    expect(store.size).toBe(0);
  });

  it('consolidates a stored state and persists it under bogle_users/{uid}/frontier_cognitive/state', async () => {
    const { db, store } = createMockFirestore();
    const path = 'bogle_users/user_sleep_2/frontier_cognitive/state';
    store.set(path, {
      ...SAMPLE_STATE,
      userId: 'user_sleep_2',
      intentions: [
        {
          id: 'int-old',
          cueKeywords: ['report'],
          prompt: 'Ask about the report.',
          expiresAtIso: '2026-12-01T00:00:00Z',
          priority: 0.5,
        },
      ],
    });
    const result = await runNightlyFrontierConsolidation(
      { userId: 'user_sleep_2', nowIso: '2026-12-18T03:00:00Z' },
      db,
      { FRONTIER_COGNITIVE_LOOP: 'on' }
    );

    expect(result.ran).toBe(true);
    expect(result.persisted).toBe(true);
    expect(result.expiredIntentionsPruned).toBe(1);
    expect(store.get(path)?.lastSleepRunIso).toBe('2026-12-18T03:00:00Z');
  });
});

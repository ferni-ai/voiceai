import type { Firestore } from '@google-cloud/firestore';
import { describe, expect, it } from 'vitest';
import { frontierTurnHint } from '../../../agents/personas/frontier-turn-directive.js';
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

describe('Frontier 2027 Live Voice Turn & Overnight Consolidation Wiring', () => {
  it('returns empty string when FRONTIER_COGNITIVE_LOOP is off or turn is careful', () => {
    const session = { userData: { userId: 'user_voice_1' } };
    expect(frontierTurnHint(session, 'Ready to plan my morning', undefined, {})).toBe('');
    expect(
      frontierTurnHint(
        session,
        'I need help right now',
        { careful: true },
        { FRONTIER_COGNITIVE_LOOP: 'on' }
      )
    ).toBe('');
  });

  it('preloads cognitive state non-blockingly on turn 1 and emits live directive on turn 2', async () => {
    const { db, store } = createMockFirestore();
    store.set('bogle_users/user_voice_2/frontier_cognitive/state', {
      schemaVersion: 1,
      userId: 'user_voice_2',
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
    });

    const session = { userData: { userId: 'user_voice_2' } };
    const env = { FRONTIER_COGNITIVE_LOOP: 'on' };

    // Turn 1 starts preload and never blocks the live voice response
    expect(
      frontierTurnHint(
        session,
        'I feel overwhelmed by this deadline sprint',
        { dbOverride: db },
        env
      )
    ).toBe('');

    // Allow preload microtasks to settle
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });

    // Turn 2 synchronously emits the restraint + playbook directive
    const hint = frontierTurnHint(
      session,
      'This deadline sprint is still overwhelming',
      { dbOverride: db },
      env
    );
    expect(hint).toContain('Protect their bandwidth');
    expect(hint).toContain('Pick one essential item');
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

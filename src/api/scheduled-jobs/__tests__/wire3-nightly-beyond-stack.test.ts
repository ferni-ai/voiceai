import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as bgHold from '../../../utils/minor-care-background-hold.js';
import { runNightlyBeyondStackBatch } from '../beyond-nightly-stack.js';

function createMockFirestore(userIds: string[] = []): {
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
    set: async (data: Record<string, unknown>) => {
      store.set(path, { ...data });
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDoc(`${name}/${id}`),
      limit: () => ({
        get: async () => ({
          docs: userIds.map((id) => ({ id })),
        }),
      }),
    }),
  } as unknown as Firestore;
  return { db, store };
}

describe('Wire 3 — Nightly Beyond-Frontier Sleep-Time Stack', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is a complete no-op when FRONTIER_NIGHTLY_BEYOND_STACK is off or account is minor-held', async () => {
    const { db, store } = createMockFirestore(['u_minor']);
    const offRes = await runNightlyBeyondStackBatch(
      db,
      {},
      { userInputs: [{ userId: 'u_adult_1' }] }
    );
    expect(offRes.ran).toBe(false);
    expect(store.size).toBe(0);

    const minorRes = await runNightlyBeyondStackBatch(
      db,
      { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' },
      { userInputs: [{ userId: 'u_minor', minorHeld: true }] }
    );
    expect(minorRes.usersUpdated).toBe(0);
    expect(store.size).toBe(0);

    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(true);
    const bgMinorRes = await runNightlyBeyondStackBatch(db, {
      FRONTIER_NIGHTLY_BEYOND_STACK: 'on',
    });
    expect(bgMinorRes.usersUpdated).toBe(0);
    expect(store.size).toBe(0);
  });

  it('runs Life Pareto Tomorrow Pre-Compiler + WCLS causal calibration and persists updated cognitive state', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db, store } = createMockFirestore();

    const batch = await runNightlyBeyondStackBatch(
      db,
      { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' },
      {
        userInputs: [
          {
            userId: 'u_nightly_pareto',
            nowIso: '2026-12-18T03:00:00Z',
            observedDayEnergy: 0.4,
            observedDayStress: 0.78,
            observedDayCognitiveLoad: 0.75,
            mrtRecords: [
              { available: true, action: 1, propensity: 0.5, stateScore: 0.8, outcome: -0.3 },
              { available: true, action: 0, propensity: 0.5, stateScore: 0.8, outcome: 0.25 },
              { available: true, action: 1, propensity: 0.5, stateScore: 0.4, outcome: -0.1 },
              { available: true, action: 0, propensity: 0.5, stateScore: 0.4, outcome: 0.2 },
              { available: true, action: 1, propensity: 0.5, stateScore: 0.9, outcome: -0.35 },
              { available: true, action: 0, propensity: 0.5, stateScore: 0.9, outcome: 0.2 },
            ],
            paretoInput: {
              graph: {
                variables: ['sleep_hours', 'energy'],
                parents: { energy: ['sleep_hours'] },
              },
              observations: [
                { sleep_hours: 5, energy: 0.35 },
                { sleep_hours: 6, energy: 0.52 },
                { sleep_hours: 7, energy: 0.7 },
                { sleep_hours: 8, energy: 0.86 },
                { sleep_hours: 5.5, energy: 0.43 },
                { sleep_hours: 7.5, energy: 0.78 },
              ],
              tomorrowPlan: { sleep_hours: 5.5, energy: 0.43 },
              targetVariable: 'energy',
              stalks: [
                { domain: 'work', state: [11], flexibility: [1] },
                { domain: 'sleep', state: [5.5], flexibility: [0.3] },
              ],
              edges: [
                {
                  id: 'cap',
                  label: 'Work + sleep daily cap',
                  sourceDomain: 'work',
                  targetDomain: 'sleep',
                  sourceMap: [[1]],
                  targetMap: [[1]],
                  offset: [15],
                  mode: 'upper_bound',
                  weight: 1,
                },
              ],
              candidates: [
                {
                  id: 'drop-syncs',
                  label: 'Drop two recurring syncs to reclaim 2h sleep',
                  interventions: { sleep_hours: 7.5 },
                  updatedStalks: [
                    { domain: 'work', state: [9], flexibility: [1] },
                    { domain: 'sleep', state: [7.5], flexibility: [0.3] },
                  ],
                  disruptionCost: 0.2,
                },
              ],
            },
          },
        ],
      }
    );
    const result = batch.results[0]!;

    expect(result.ran).toBe(true);
    expect(result.persisted).toBe(true);
    expect(result.tomorrowMoveLabel).toBe('Drop two recurring syncs to reclaim 2h sleep');
    expect(result.causalExcursionEffect).toBeLessThan(-0.05);

    const persisted = store.get('bogle_users/u_nightly_pareto/frontier_cognitive/state') as {
      intentions: Array<{ id: string }>;
      styleUplift: { intentional_silence: number; micro_action: number };
    };
    expect(persisted).toBeDefined();
    expect(persisted.intentions.some((i) => i.id === 'pareto-drop-syncs')).toBe(true);
    expect(persisted.styleUplift.intentional_silence).toBeGreaterThan(
      persisted.styleUplift.micro_action
    );
  });

  it('batch runner skips minor-held users and updates adult accounts cleanly', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockImplementation(async (uid) => uid === 'u_minor_2');
    const { db, store } = createMockFirestore(['u_minor_2', 'u_adult_2']);
    const batch = await runNightlyBeyondStackBatch(db, { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' });
    expect(batch.ran).toBe(true);
    expect(batch.usersUpdated).toBe(1);
    expect(store.has('bogle_users/u_minor_2/frontier_cognitive/state')).toBe(false);
    expect(store.has('bogle_users/u_adult_2/frontier_cognitive/state')).toBe(true);
  });
});

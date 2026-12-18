import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveNightlyBeyondInputs } from '../../../services/cognitive-loop/index.js';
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
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (store.get(path) ?? {}) : {};
      store.set(path, { ...prev, ...data });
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

const SAMPLE_MRT_RECORDS = [
  { available: true, action: 1 as const, propensity: 0.5, stateScore: 0.8, outcome: -0.3 },
  { available: true, action: 0 as const, propensity: 0.5, stateScore: 0.8, outcome: 0.25 },
  { available: true, action: 1 as const, propensity: 0.5, stateScore: 0.4, outcome: -0.1 },
  { available: true, action: 0 as const, propensity: 0.5, stateScore: 0.4, outcome: 0.2 },
  { available: true, action: 1 as const, propensity: 0.5, stateScore: 0.9, outcome: -0.35 },
  { available: true, action: 0 as const, propensity: 0.5, stateScore: 0.9, outcome: 0.2 },
];

const SAMPLE_PARETO_INPUT = {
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
      mode: 'upper_bound' as const,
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
};

describe('Wire 3 — Nightly Beyond-Frontier Sleep-Time Stack (production store path)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is a complete no-op when FRONTIER_NIGHTLY_BEYOND_STACK is off', async () => {
    const { db, store } = createMockFirestore(['u_adult_1']);
    await saveNightlyBeyondInputs('u_adult_1', { mrtRecords: SAMPLE_MRT_RECORDS }, db);

    const offRes = await runNightlyBeyondStackBatch(db, {});
    expect(offRes.ran).toBe(false);
    expect(offRes.usersUpdated).toBe(0);
    expect(store.has('bogle_users/u_adult_1/frontier_cognitive/state')).toBe(false);
  });

  it('reads real stored MRT & Pareto docs from Firestore with zero overrides, skips minors, and persists calibrated state', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockImplementation(async (uid) => uid === 'u_minor_1');
    const { db, store } = createMockFirestore(['u_minor_1', 'u_nightly_pareto', 'u_no_inputs']);

    // Persist inputs under bogle_users/{uid}/frontier_cognitive/nightly_inputs (same helper routes call)
    await saveNightlyBeyondInputs(
      'u_minor_1',
      { mrtRecords: SAMPLE_MRT_RECORDS, paretoInput: SAMPLE_PARETO_INPUT },
      db
    );
    await saveNightlyBeyondInputs('u_nightly_pareto', { mrtRecords: SAMPLE_MRT_RECORDS }, db);
    await saveNightlyBeyondInputs('u_nightly_pareto', { paretoInput: SAMPLE_PARETO_INPUT }, db);

    // Production batch call shape: zero userInputs override
    const batch = await runNightlyBeyondStackBatch(db, { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' });
    expect(batch.ran).toBe(true);
    expect(batch.usersUpdated).toBe(1);

    // Minor account skipped fail-closed; user without inputs skipped cleanly
    expect(store.has('bogle_users/u_minor_1/frontier_cognitive/state')).toBe(false);
    expect(store.has('bogle_users/u_no_inputs/frontier_cognitive/state')).toBe(false);

    const adultRes = batch.results.find((r) => r.userId === 'u_nightly_pareto');
    expect(adultRes?.ran).toBe(true);
    expect(adultRes?.persisted).toBe(true);
    expect(adultRes?.tomorrowMoveLabel).toBe('Drop two recurring syncs to reclaim 2h sleep');
    expect(adultRes?.causalExcursionEffect).toBeLessThan(-0.05);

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
});

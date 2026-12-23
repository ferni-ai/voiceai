import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveNightlyBeyondInputs } from '../../../services/cognitive-loop/index.js';
import { erasingMark } from '../../../utils/erasing-mark.js';
import * as bgHold from '../../../utils/minor-care-background-hold.js';
import { runNightlyBeyondStackBatch } from '../beyond-nightly-stack.js';

function createMockFirestore(userIds: string[] = []): {
  db: Firestore;
  store: Map<string, Record<string, unknown>>;
} {
  const store = new Map<string, Record<string, unknown>>();
  for (const id of userIds) {
    store.set(`bogle_users/${id}`, {});
  }
  type Filter = (d: Record<string, unknown>) => boolean;
  const query = (prefix: string, filters: Filter[] = []) => ({
    where: (field: string, op: string, val: unknown) =>
      query(prefix, [
        ...filters,
        (d) => (op === '>=' ? String(d[field] ?? '') >= String(val) : d[field] === val),
      ]),
    orderBy: () => query(prefix, filters),
    limit: () => query(prefix, filters),
    get: async () => ({
      docs: [...store.entries()]
        .filter(([path, d]) => {
          const rest = path.slice(prefix.length + 1);
          return path.startsWith(`${prefix}/`) && !rest.includes('/') && filters.every((f) => f(d));
        })
        .map(([path, d]) => ({ id: path.slice(prefix.length + 1), data: () => d })),
    }),
  });
  const makeDoc = (path: string) => ({
    collection: (sub: string) => ({
      doc: (id: string) => makeDoc(`${path}/${sub}/${id}`),
      ...query(`${path}/${sub}`),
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
  const listRoot = (name: string, orderField?: string, dir: 'asc' | 'desc' = 'asc', lim = 50) => {
    const prefix = `${name}/`;
    const entries: Array<{ id: string; data: Record<string, unknown> }> = [];
    for (const [path, data] of store.entries()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (rest.includes('/')) continue;
      if (orderField !== undefined && data[orderField] === undefined) continue;
      entries.push({ id: rest, data });
    }
    if (orderField !== undefined) {
      entries.sort((a, b) => {
        const av = String(a.data[orderField] ?? '');
        const bv = String(b.data[orderField] ?? '');
        return dir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
      });
    } else {
      entries.sort((a, b) => a.id.localeCompare(b.id));
    }
    return entries.slice(0, lim).map((e) => ({ id: e.id }));
  };
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDoc(`${name}/${id}`),
      orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') => ({
        limit: (lim: number) => ({
          get: async () => ({
            docs: listRoot(name, field, dir, lim),
          }),
        }),
      }),
      limit: (lim: number) => ({
        get: async () => ({
          docs: listRoot(name, undefined, 'asc', lim),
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
    vi.useRealTimers();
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

  it('skips a user with a crisis inside the quiet window, before any write, as calibration does', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db, store } = createMockFirestore(['u_crisis_recent', 'u_adult_ok']);
    const inputs = { mrtRecords: SAMPLE_MRT_RECORDS, paretoInput: SAMPLE_PARETO_INPUT };
    await saveNightlyBeyondInputs('u_crisis_recent', inputs, db);
    await saveNightlyBeyondInputs('u_adult_ok', inputs, db);
    store.set('bogle_users/u_crisis_recent/crisis_signals/sig_1', {
      timestamp: new Date(Date.now() - 24 * 3_600_000).toISOString(),
      signals: { severity: 7 },
      source: 'detector',
    });

    const batch = await runNightlyBeyondStackBatch(db, { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' });
    expect(batch.results.find((r) => r.userId === 'u_crisis_recent')?.ran).toBe(false);
    expect(store.has('bogle_users/u_crisis_recent/frontier_cognitive/state')).toBe(false);
    // The same batch still runs for an adult with no hold, so the skip is the crisis window's.
    expect(batch.results.find((r) => r.userId === 'u_adult_ok')?.ran).toBe(true);
    expect(store.has('bogle_users/u_adult_ok/frontier_cognitive/state')).toBe(true);
  });

  it('skips a user whose record carries the erasing mark, before any write, as calibration does', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db, store } = createMockFirestore(['u_erasing', 'u_adult_ok']);
    const inputs = { mrtRecords: SAMPLE_MRT_RECORDS, paretoInput: SAMPLE_PARETO_INPUT };
    await saveNightlyBeyondInputs('u_erasing', inputs, db);
    await saveNightlyBeyondInputs('u_adult_ok', inputs, db);
    store.set('bogle_users/u_erasing', {
      ...store.get('bogle_users/u_erasing'),
      ...erasingMark(),
    });

    const batch = await runNightlyBeyondStackBatch(db, { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' });
    expect(batch.results.find((r) => r.userId === 'u_erasing')?.ran).toBe(false);
    expect(store.has('bogle_users/u_erasing/frontier_cognitive/state')).toBe(false);
    expect(batch.results.find((r) => r.userId === 'u_adult_ok')?.ran).toBe(true);
    expect(store.has('bogle_users/u_adult_ok/frontier_cognitive/state')).toBe(true);
  });

  it('reaches a user with stored inputs even when they sort past maxUsers in bogle_users', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db, store } = createMockFirestore(['u_a_first', 'u_b_second', 'u_z_last']);

    // Only the user sorting last (past maxUsers=2) has stored nightly inputs
    await saveNightlyBeyondInputs(
      'u_z_last',
      { mrtRecords: SAMPLE_MRT_RECORDS, paretoInput: SAMPLE_PARETO_INPUT },
      db
    );

    const batch = await runNightlyBeyondStackBatch(db, { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' }, 2);
    expect(batch.ran).toBe(true);
    expect(batch.usersUpdated).toBe(1);
    expect(store.has('bogle_users/u_a_first/frontier_cognitive/state')).toBe(false);
    expect(store.has('bogle_users/u_b_second/frontier_cognitive/state')).toBe(false);
    expect(store.has('bogle_users/u_z_last/frontier_cognitive/state')).toBe(true);
  });

  it('replays nothing from inputs saved past the plan horizon: no new or refreshed intention, no style change', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    vi.useFakeTimers({ toFake: ['Date'] });
    const ON = { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' };
    const { db, store } = createMockFirestore(['u_ran_before', 'u_never_ran']);
    const inputs = { mrtRecords: SAMPLE_MRT_RECORDS, paretoInput: SAMPLE_PARETO_INPUT };

    vi.setSystemTime(new Date('2026-12-10T20:00:00Z'));
    await saveNightlyBeyondInputs('u_ran_before', inputs, db);
    vi.setSystemTime(new Date('2026-12-11T03:00:00Z'));
    const first = await runNightlyBeyondStackBatch(db, ON);
    expect(first.usersUpdated).toBe(1);
    const statePath = 'bogle_users/u_ran_before/frontier_cognitive/state';
    const afterFirst = structuredClone(store.get(statePath));
    expect(afterFirst).toBeDefined();

    vi.setSystemTime(new Date('2026-12-07T20:00:00Z'));
    await saveNightlyBeyondInputs('u_never_ran', inputs, db);

    // Three nights later both users' inputs are past the 36h horizon.
    vi.setSystemTime(new Date('2026-12-13T03:00:00Z'));
    const later = await runNightlyBeyondStackBatch(db, ON);
    expect(later.usersUpdated).toBe(0);
    expect(later.results.every((r) => !r.ran)).toBe(true);
    expect(store.get(statePath)).toEqual(afterFirst);
    expect(store.has('bogle_users/u_never_ran/frontier_cognitive/state')).toBe(false);
  });

  it('keeps the tomorrow intention expiring 36h after the plan was saved, however many nights run', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    vi.useFakeTimers({ toFake: ['Date'] });
    const ON = { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' };
    const { db, store } = createMockFirestore(['u_plan']);
    vi.setSystemTime(new Date('2026-12-10T20:00:00Z'));
    await saveNightlyBeyondInputs('u_plan', { paretoInput: SAMPLE_PARETO_INPUT }, db);

    const expiry = (): string | undefined =>
      (
        store.get('bogle_users/u_plan/frontier_cognitive/state') as
          { intentions: Array<{ id: string; expiresAtIso: string }> } | undefined
      )?.intentions.find((i) => i.id === 'pareto-drop-syncs')?.expiresAtIso;

    vi.setSystemTime(new Date('2026-12-10T21:00:00Z'));
    expect((await runNightlyBeyondStackBatch(db, ON)).usersUpdated).toBe(1);
    expect(expiry()).toBe('2026-12-12T08:00:00.000Z');

    vi.setSystemTime(new Date('2026-12-11T20:00:00Z'));
    expect((await runNightlyBeyondStackBatch(db, ON)).usersUpdated).toBe(1);
    expect(expiry()).toBe('2026-12-12T08:00:00.000Z');
  });

  it('does not revive an expired plan when only fresh MRT records are saved', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    vi.useFakeTimers({ toFake: ['Date'] });
    const { db, store } = createMockFirestore(['u_mrt_late']);
    vi.setSystemTime(new Date('2026-12-10T20:00:00Z'));
    await saveNightlyBeyondInputs('u_mrt_late', { paretoInput: SAMPLE_PARETO_INPUT }, db);

    // Past the plan's 36h horizon, the member posts MRT records only.
    vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
    await saveNightlyBeyondInputs('u_mrt_late', { mrtRecords: SAMPLE_MRT_RECORDS }, db);
    vi.setSystemTime(new Date('2026-12-12T11:00:00Z'));
    const batch = await runNightlyBeyondStackBatch(db, { FRONTIER_NIGHTLY_BEYOND_STACK: 'on' });

    // The fresh records still calibrate style; the old plan stays dead.
    const res = batch.results.find((r) => r.userId === 'u_mrt_late');
    expect(res?.ran).toBe(true);
    expect(res?.causalExcursionEffect).toBeLessThan(-0.05);
    expect(res?.tomorrowMoveLabel).toBeUndefined();
    const state = store.get('bogle_users/u_mrt_late/frontier_cognitive/state') as {
      intentions: Array<{ id: string }>;
    };
    expect(state.intentions.map((i) => i.id)).not.toContain('pareto-drop-syncs');
  });
});

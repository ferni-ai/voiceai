/**
 * Unit & integration tests for Apple Health v2 (`APPLE_HEALTH_V2`, W7) & Whoop
 * (`WELLNESS_SIGNALS`, W6) summary-only daily totals, 0 fact writes, 100% disconnect
 * deletion of `apple_health_data/{uid}/daily`, flag-off no-op, and zero-PII log spy.
 *
 * Fictional fixtures only (Sam Rivera, Mia).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loggerState = vi.hoisted(() => {
  const calls: Array<{ level: string; args: unknown[] }> = [];
  const modules: string[] = [];
  const make = (level: string) =>
    vi.fn((...args: unknown[]) => {
      calls.push({ level, args });
    });
  const spy = {
    debug: make('debug'),
    info: make('info'),
    warn: make('warn'),
    error: make('error'),
  };
  const createLoggerSpy = vi.fn((opts?: { module?: string } | string) => {
    modules.push(typeof opts === 'string' ? opts : (opts?.module ?? 'unknown'));
    return spy;
  });
  return { calls, modules, spy, createLoggerSpy };
});

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: loggerState.createLoggerSpy,
}));

import {
  disconnectAppleHealthV2,
  firestoreAppleHealthDailyStore,
  ingestAppleHealthV2DailyTotals,
  readWellnessSignals,
  type AppleHealthDailyStorePort,
  type AppleHealthDailyTotals,
} from '../index.js';

const MODULE_LOAD_LOGGER_SNAPSHOT = {
  createLoggerCallCount: loggerState.createLoggerSpy.mock.calls.length,
  registeredModules: [...loggerState.modules],
};

const UID = 'u-sam-rivera';
const OTHER_UID = 'u-mia-other';
const ALL_ON = { WELLNESS_SIGNALS: 'on', APPLE_HEALTH_V2: 'on' };
const ALL_OFF = { WELLNESS_SIGNALS: 'off', APPLE_HEALTH_V2: 'off' };

function createMemoryFirestore() {
  const docs = new Map<string, Record<string, unknown>>();
  const snap = (path: string) => ({
    id: path.split('/').pop() ?? '',
    exists: docs.has(path),
    ref: docRef(path),
    data: () => (docs.has(path) ? structuredClone(docs.get(path)) : undefined),
  });
  function colRef(path: string) {
    const query = (maxLimit = Infinity): Record<string, unknown> => ({
      limit: (n: number) => query(n),
      doc: (id: string) => docRef(`${path}/${id}`),
      get: async () => {
        const direct = [...docs.keys()]
          .filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
          .sort()
          .slice(0, maxLimit)
          .map(snap);
        return { empty: direct.length === 0, docs: direct };
      },
    });
    return query();
  }
  function docRef(path: string): Record<string, unknown> {
    return {
      path,
      id: path.split('/').pop() ?? '',
      get: async () => snap(path),
      delete: async () => {
        docs.delete(path);
      },
      collection: (sub: string) => colRef(`${path}/${sub}`),
    };
  }
  const db = {
    collection: (path: string) => colRef(path),
    runTransaction: async <T>(fn: (tx: Record<string, unknown>) => Promise<T>): Promise<T> =>
      fn({
        get: async (ref: { path: string }) => snap(ref.path),
        set: (ref: { path: string }, data: Record<string, unknown>) => {
          docs.set(ref.path, structuredClone(data));
        },
      }),
  } as unknown as FirebaseFirestore.Firestore;
  return { db, docs };
}

function makeDay(
  date: string,
  overrides: Partial<AppleHealthDailyTotals> = {}
): AppleHealthDailyTotals {
  return {
    date,
    asleepMinutes: 460,
    inBedMinutes: 495,
    bedtimeSlot15m: '22:30',
    wakeSlot15m: '06:30',
    steps: 8500,
    workoutCount: 1,
    workoutMinutes: 35,
    workoutCoarseTypes: ['walk'],
    restingHeartRateBpm: 58,
    mindfulMinutes: 10,
    ...overrides,
  };
}

const WELLNESS_PII = ['Sam Rivera', 'Mia', 'Biscuit', 'Apple Watch Ultra'] as const;

function assertZeroWellnessPiiLogged(minCalls: number): void {
  expect(loggerState.calls.length).toBeGreaterThanOrEqual(minCalls);
  const dumped = JSON.stringify(loggerState.calls);
  for (const pii of WELLNESS_PII) {
    expect(dumped).not.toContain(pii);
  }
}

describe('PR 2.4 Apple Health v2 & Whoop WellnessSignals port', () => {
  beforeEach(() => {
    loggerState.calls.length = 0;
  });

  afterEach(() => {
    if (loggerState.calls.length > 0) {
      assertZeroWellnessPiiLogged(1);
    }
  });

  it('is a zero-read/zero-write no-op when APPLE_HEALTH_V2 and WELLNESS_SIGNALS are off', async () => {
    const spyStore: AppleHealthDailyStorePort = {
      writeDailyTotals: vi.fn(async () => undefined),
      listDailyTotals: vi.fn(async () => []),
      deleteAllDailyTotals: vi.fn(async () => 0),
      countDailyTotals: vi.fn(async () => 0),
      pruneOlderThan: vi.fn(async () => 0),
    };
    expect(
      await ingestAppleHealthV2DailyTotals(spyStore, UID, [makeDay('2026-10-15')], {}, ALL_OFF)
    ).toEqual({
      ok: false,
      reason: 'disabled',
      persistedToFacts: 0,
    });
    expect(await disconnectAppleHealthV2(spyStore, UID, ALL_OFF)).toEqual({
      ok: false,
      reason: 'disabled',
      deletedCount: 0,
      remainingCount: 0,
    });
    expect(await readWellnessSignals({ appleHealth: spyStore }, UID, {}, ALL_OFF)).toEqual({
      ok: false,
      reason: 'disabled',
      signals: [],
      persistedToFacts: 0,
    });

    expect(spyStore.writeDailyTotals).not.toHaveBeenCalled();
    expect(spyStore.listDailyTotals).not.toHaveBeenCalled();
    expect(spyStore.deleteAllDailyTotals).not.toHaveBeenCalled();
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.createLoggerCallCount).toBeGreaterThanOrEqual(2);
    expect(MODULE_LOAD_LOGGER_SNAPSHOT.registeredModules).toEqual(
      expect.arrayContaining(['ontology-port-wellness', 'ontology-apple-health-daily-store'])
    );
  });

  it('rejects raw samples & source metadata, computes baseline WellnessSignals with 0 fact writes, and deletes 100% of apple_health_data/{uid}/daily on disconnect', async () => {
    const { db, docs } = createMemoryFirestore();
    const store = firestoreAppleHealthDailyStore(db);

    expect(
      await ingestAppleHealthV2DailyTotals(
        store,
        UID,
        [{ ...makeDay('2026-10-15'), samples: [{ bpm: 72 }] }],
        {},
        ALL_ON
      )
    ).toEqual({ ok: false, reason: 'raw_samples_forbidden', persistedToFacts: 0 });
    expect(
      await ingestAppleHealthV2DailyTotals(
        store,
        UID,
        [{ ...makeDay('2026-10-15'), sourceName: 'Apple Watch Ultra' }],
        {},
        ALL_ON
      )
    ).toEqual({ ok: false, reason: 'source_metadata_forbidden', persistedToFacts: 0 });
    expect(docs.size).toBe(0);

    const days = [
      makeDay('2026-10-09', { asleepMinutes: 470, restingHeartRateBpm: 56 }),
      makeDay('2026-10-10', { asleepMinutes: 465, restingHeartRateBpm: 57 }),
      makeDay('2026-10-11', { asleepMinutes: 480, restingHeartRateBpm: 56 }),
      makeDay('2026-10-12', { asleepMinutes: 460, restingHeartRateBpm: 57 }),
      makeDay('2026-10-13', { asleepMinutes: 350, restingHeartRateBpm: 59, mindfulMinutes: 10 }),
      makeDay('2026-10-14', { asleepMinutes: 340, restingHeartRateBpm: 65, mindfulMinutes: 12 }),
      makeDay('2026-10-15', { asleepMinutes: 330, restingHeartRateBpm: 66, mindfulMinutes: 15 }),
    ];
    const ing = await ingestAppleHealthV2DailyTotals(
      store,
      UID,
      days,
      { now: new Date('2026-10-15T12:00:00Z') },
      ALL_ON
    );
    expect(ing).toMatchObject({ ok: true, persistedToFacts: 0 });
    await store.writeDailyTotals(OTHER_UID, makeDay('2026-10-15'));

    // Zero health docs ever written under bogle_users/{uid}/facts
    expect([...docs.keys()].filter((k) => k.includes('/facts/'))).toHaveLength(0);

    const signals = await readWellnessSignals({ appleHealth: store }, UID, {}, ALL_ON);
    expect(signals.ok).toBe(true);
    if (signals.ok) {
      expect(signals.persistedToFacts).toBe(0);
      expect(signals.signals.map((s) => s.kind)).toEqual(
        expect.arrayContaining(['sleep_deficit_3d', 'mindful_streak', 'resting_hr_elevated'])
      );
    }

    // Disconnect deletes 100% of apple_health_data/{uid}/daily while sparing OTHER_UID
    const disc = await disconnectAppleHealthV2(store, UID, ALL_ON);
    expect(disc).toEqual({ ok: true, deletedCount: 7, remainingCount: 0 });
    expect(
      [...docs.keys()].filter((k) => k.startsWith(`apple_health_data/${UID}/daily/`))
    ).toHaveLength(0);
    expect(docs.has(`apple_health_data/${OTHER_UID}/daily/2026-10-15`)).toBe(true);

    // Non-vacuous log spy + zero PII leak proof
    assertZeroWellnessPiiLogged(4);
  });

  it('fails closed with remnants_remaining if disconnect read-back sees leftover daily docs', async () => {
    const brokenStore: AppleHealthDailyStorePort = {
      writeDailyTotals: async () => undefined,
      listDailyTotals: async () => [],
      deleteAllDailyTotals: async () => 1,
      countDailyTotals: async () => 2,
      pruneOlderThan: async () => 0,
    };
    expect(await disconnectAppleHealthV2(brokenStore, UID, ALL_ON)).toEqual({
      ok: false,
      reason: 'remnants_remaining',
      deletedCount: 1,
      remainingCount: 2,
    });
  });
});

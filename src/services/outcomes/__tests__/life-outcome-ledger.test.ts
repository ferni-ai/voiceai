import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Firestore } from '@google-cloud/firestore';

import { eraseUserRecord, findUserRecordRemnants } from '../../platform/erase-user-record.js';
import { ERASED_STORES } from '../../platform/user-stores.js';
import { exportUserRecords } from '../../platform/user-records-export.js';
import {
  LIFE_OUTCOMES_COLLECTION,
  LIFE_OUTCOMES_SUBCOLLECTION,
  OUTCOME_DOMAINS,
  OUTCOME_HORIZONS,
  OUTCOME_SOURCES,
  buildLifeOutcomeBqRow,
  recordLifeOutcome,
  type CohortArm,
  type LifeOutcomeBqBuildResult,
  type LifeOutcomeBqRow,
  type OutcomeBlockReason,
  type OutcomeDomain,
  type OutcomeEntryInput,
  type OutcomeHorizonDays,
  type OutcomeRejectReason,
  type OutcomeSource,
  type RecordOutcomeOptions,
  type RecordOutcomeResult,
  type StoredOutcomeEntry,
} from '../life-outcome-ledger.js';

const logged = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: () => logged,
  };
});

vi.mock('firebase-admin/firestore', async () => vi.importActual('firebase-admin/firestore'));

vi.mock('../../outreach/outreach-intelligence.js', () => ({
  eraseUserOutreachData: vi.fn(async () => undefined),
}));

vi.mock('../../identity/firebase-auth.js', () => ({
  getFirebaseUserOrThrow: vi.fn(async () => null),
}));

const ENV_ON = {
  LIFE_OUTCOME_LEDGER: 'on',
  LOG_HASH_SECRET: 'test-hmac-secret-horizon-h0-3',
  NODE_ENV: 'test',
};

function makeFakeFirestore(seed: Record<string, Record<string, unknown>> = {}): {
  db: Firestore;
  docs: Map<string, Record<string, unknown>>;
} {
  const docs = new Map<string, Record<string, unknown>>(Object.entries(seed));

  const subcollectionsOf = (prefix: string): Array<{ id: string }> => {
    const ids = new Set<string>();
    for (const path of docs.keys()) {
      if (!path.startsWith(`${prefix}/`)) continue;
      const [sub] = path.slice(prefix.length + 1).split('/');
      if (sub) ids.add(sub);
    }
    return [...ids].map((id) => ({ id }));
  };

  const docRef = (path: string) => ({
    path,
    id: path.split('/').pop() ?? '',
    get: async () => ({
      id: path.split('/').pop() ?? '',
      exists: docs.has(path),
      data: () => docs.get(path),
      get: (field: string) => docs.get(path)?.[field],
    }),
    set: async (data: Record<string, unknown>) => {
      docs.set(path, { ...data });
    },
    update: async (patch: Record<string, unknown>) => {
      const cur = docs.get(path);
      if (!cur) throw Object.assign(new Error('not found'), { code: 5 });
      docs.set(path, { ...cur, ...patch });
    },
    collection: (sub: string) => colRef(`${path}/${sub}`),
    listCollections: async () => subcollectionsOf(path),
  });

  const colRef = (colPath: string) => {
    const entries = () =>
      [...docs.entries()].filter(([k]) => {
        if (!k.startsWith(`${colPath}/`)) return false;
        return !k.slice(colPath.length + 1).includes('/');
      });
    const makeSnap = (list: Array<[string, Record<string, unknown>]>) => ({
      empty: list.length === 0,
      docs: list.map(([k, v]) => ({
        id: k.slice(colPath.length + 1),
        exists: true,
        ref: docRef(k),
        data: () => v,
      })),
    });
    const chain = {
      id: colPath.split('/').pop() ?? '',
      doc: (id: string) => docRef(`${colPath}/${id}`),
      listDocuments: async () => entries().map(([k]) => docRef(k)),
      orderBy: () => chain,
      startAfter: () => chain,
      limit: (n: number) => ({
        get: async () => makeSnap(entries().slice(0, n)),
      }),
      get: async () => makeSnap(entries()),
      where: (field: string, _op: string, value: unknown) => {
        const run = async () => makeSnap(entries().filter(([, v]) => v[field] === value));
        const whereChain = {
          get: run,
          orderBy: () => whereChain,
          startAfter: () => whereChain,
          limit: () => ({ get: run }),
        };
        return whereChain;
      },
    };
    return chain;
  };

  const raw = {
    doc: (path: string) => docRef(path),
    collection: (name: string) => colRef(name),
    recursiveDelete: async (ref: { path: string }) => {
      for (const key of [...docs.keys()]) {
        if (key === ref.path || key.startsWith(`${ref.path}/`)) docs.delete(key);
      }
    },
  };

  return { db: raw as unknown as Firestore, docs };
}

function makeInput(overrides: Partial<OutcomeEntryInput> = {}): OutcomeEntryInput {
  const domain: OutcomeDomain = 'sleep_hrv';
  const horizonDays: OutcomeHorizonDays = 30;
  const source: OutcomeSource = 'oura';
  const cohortArm: CohortArm = 'treatment';
  return {
    userId: 'user-h0-1',
    domain,
    horizonDays,
    source,
    baselineValue: 48.2,
    currentValue: 55.6,
    sampleDays: 28,
    recordedAt: '2026-12-10T12:00:00.000Z',
    wellbeingScore: 4,
    socialVitalityScore: 4,
    cohortArm,
    consented: true,
    minorHeld: false,
    ...overrides,
  };
}

describe('life-outcome-ledger', () => {
  beforeEach(() => {
    logged.info.mockClear();
    logged.warn.mockClear();
    logged.error.mockClear();
    logged.debug.mockClear();
  });

  it('exports closed domain, horizon, source, and collection constants', () => {
    expect(LIFE_OUTCOMES_COLLECTION).toBe('bogle_users');
    expect(LIFE_OUTCOMES_SUBCOLLECTION).toBe('life_outcomes');
    expect(OUTCOME_HORIZONS).toEqual([30, 90, 365]);
    expect(OUTCOME_DOMAINS).toContain('sleep_hrv');
    expect(OUTCOME_SOURCES).toContain('micro_checkin');
  });

  it('fails closed with zero writes when LIFE_OUTCOME_LEDGER flag is off', async () => {
    const { db, docs } = makeFakeFirestore();
    const bqSink = vi.fn();
    const res: RecordOutcomeResult = await recordLifeOutcome(makeInput(), {
      db,
      env: { LIFE_OUTCOME_LEDGER: 'off' },
      bqSink,
    });
    const expectedReason: OutcomeBlockReason = 'flag_off';
    expect(res).toEqual({ status: 'blocked', reason: expectedReason });
    expect(docs.size).toBe(0);
    expect(bqSink).not.toHaveBeenCalled();
  });

  it('enforces minor-care zero-write hold even when flag is on and consented is true', async () => {
    const { db, docs } = makeFakeFirestore();
    const bqSink = vi.fn();
    const res = await recordLifeOutcome(makeInput({ minorHeld: true, consented: true }), {
      db,
      env: ENV_ON,
      bqSink,
    });
    expect(res).toEqual({ status: 'blocked', reason: 'minor_care_hold' });
    expect(docs.size).toBe(0);
    expect(bqSink).not.toHaveBeenCalled();
  });

  it('fails closed when user consent is absent', async () => {
    const { db, docs } = makeFakeFirestore();
    const res = await recordLifeOutcome(makeInput({ consented: false }), { db, env: ENV_ON });
    expect(res).toEqual({ status: 'blocked', reason: 'unconsented' });
    expect(docs.size).toBe(0);
  });

  it('records structured numeric deltas under bogle_users/{uid}/life_outcomes and emits zero-PII BQ row', async () => {
    const { db, docs } = makeFakeFirestore();
    const emitted: LifeOutcomeBqRow[] = [];
    const options: RecordOutcomeOptions = {
      db,
      env: ENV_ON,
      bqSink: (row) => {
        emitted.push(row);
      },
    };
    const res = await recordLifeOutcome(makeInput({ horizonDays: 90 }), options);
    expect(res.status).toBe('recorded');
    if (res.status !== 'recorded') return;
    expect(res.bqEmitted).toBe(true);

    const path = 'bogle_users/user-h0-1/life_outcomes/sleep_hrv_90d_2026-12-10';
    expect(docs.has(path)).toBe(true);
    const stored: StoredOutcomeEntry = res.entry;
    expect(stored.delta).toBeCloseTo(7.4, 5);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.user_hash).toMatch(/^[a-f0-9]{32}$/);
    expect(JSON.stringify(emitted[0])).not.toContain('user-h0-1');
  });

  it('refuses BQ row when BQ_HASH_SECRET is missing without blocking Firestore write', async () => {
    const { db } = makeFakeFirestore();
    const bqSink = vi.fn();
    const res = await recordLifeOutcome(makeInput(), {
      db,
      env: { LIFE_OUTCOME_LEDGER: 'on' },
      bqSink,
    });
    expect(res.status).toBe('recorded');
    if (res.status !== 'recorded') return;
    expect(res.bqEmitted).toBe(false);
    expect(bqSink).not.toHaveBeenCalled();

    const built: LifeOutcomeBqBuildResult = buildLifeOutcomeBqRow('user-h0-1', res.entry, {});
    expect(built).toEqual({ refused: 'missing_hash_secret' });
  });

  it('rejects PII/raw-text fields and leaks zero canary strings to logs, Firestore, or BigQuery', async () => {
    const { db, docs } = makeFakeFirestore();
    const emitted: LifeOutcomeBqRow[] = [];
    const canaries = [
      'Sam Rivera',
      '555-0199',
      'sam@example.com',
      'Raw journal: felt overwhelmed after meeting Sam Rivera',
    ];

    const hostilePayloads: Array<Record<string, unknown>> = [
      { ...makeInput(), journalText: canaries[3] },
      { ...makeInput(), transcript: `Call with ${canaries[0]} at ${canaries[1]}` },
      { ...makeInput(), email: canaries[2] },
      { ...makeInput(), userId: canaries[2] },
      { ...makeInput(), entryId: 'entry_555-0199' },
    ];

    const results = await Promise.all(
      hostilePayloads.map((payload) =>
        recordLifeOutcome(payload as unknown as OutcomeEntryInput, {
          db,
          env: ENV_ON,
          bqSink: (row) => {
            emitted.push(row);
          },
        })
      )
    );
    for (const res of results) {
      expect(res.status).toBe('rejected');
      if (res.status === 'rejected') {
        const allowedReasons: OutcomeRejectReason[] = [
          'disallowed_or_pii_field',
          'invalid_user_id',
          'invalid_entry_id',
        ];
        expect(allowedReasons).toContain(res.reason);
      }
    }

    const totalLogCalls =
      logged.info.mock.calls.length +
      logged.warn.mock.calls.length +
      logged.error.mock.calls.length;
    expect(totalLogCalls).toBeGreaterThanOrEqual(hostilePayloads.length);

    const allSerialized = JSON.stringify({
      info: logged.info.mock.calls,
      warn: logged.warn.mock.calls,
      error: logged.error.mock.calls,
      docs: [...docs.entries()],
      emitted,
    });
    for (const canary of canaries) {
      expect(allSerialized).not.toContain(canary);
    }
    expect(docs.size).toBe(0);
    expect(emitted).toHaveLength(0);
  });

  it('rejects non-finite numeric values and invalid timestamps cleanly', async () => {
    const { db } = makeFakeFirestore();
    const badNumbers = await recordLifeOutcome(makeInput({ currentValue: Number.NaN }), {
      db,
      env: ENV_ON,
    });
    expect(badNumbers).toEqual({ status: 'rejected', reason: 'invalid_numeric' });

    const badScore = await recordLifeOutcome(makeInput({ wellbeingScore: 9 }), {
      db,
      env: ENV_ON,
    });
    expect(badScore).toEqual({ status: 'rejected', reason: 'invalid_numeric' });

    const badDate = await recordLifeOutcome(makeInput({ recordedAt: 'not-a-date' }), {
      db,
      env: ENV_ON,
    });
    expect(badDate).toEqual({ status: 'rejected', reason: 'invalid_timestamp' });
  });

  it('round-trips through exportUserRecords and eraseUserRecord with zero remnants', async () => {
    const { db, docs } = makeFakeFirestore({
      'bogle_users/user-h0-1': { name: 'Member One' },
      'bogle_users/user-h0-2/life_outcomes/sleep_hrv_30d_2026-12-10': {
        entryId: 'sleep_hrv_30d_2026-12-10',
        domain: 'sleep_hrv',
        horizonDays: 30,
        source: 'oura',
        baselineValue: 40,
        currentValue: 45,
        delta: 5,
        sampleDays: 30,
        recordedAt: '2026-12-10T12:00:00.000Z',
        schemaVersion: 1,
      },
    });

    const recorded = await recordLifeOutcome(makeInput({ horizonDays: 365 }), { db, env: ENV_ON });
    expect(recorded.status).toBe('recorded');

    const exported = await exportUserRecords('user-h0-1', undefined, db);
    const exportedOutcomes = exported['bogle_users/{uid}/life_outcomes'];
    expect(Array.isArray(exportedOutcomes)).toBe(true);
    if (Array.isArray(exportedOutcomes)) {
      expect(exportedOutcomes).toHaveLength(1);
      expect(exportedOutcomes[0]).toMatchObject({
        domain: 'sleep_hrv',
        horizonDays: 365,
      });
    }

    const userStores = ERASED_STORES.filter((s) => s.collection === 'bogle_users');
    await eraseUserRecord('user-h0-1', db, userStores, []);
    expect(await findUserRecordRemnants(db, 'user-h0-1', userStores)).toEqual([]);
    expect(docs.has('bogle_users/user-h0-1/life_outcomes/sleep_hrv_365d_2026-12-10')).toBe(false);
    expect(docs.has('bogle_users/user-h0-2/life_outcomes/sleep_hrv_30d_2026-12-10')).toBe(true);
  });
});

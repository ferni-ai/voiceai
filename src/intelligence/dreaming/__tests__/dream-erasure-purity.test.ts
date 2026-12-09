/**
 * Zero-PII `dream_runs` parser validation, erasure & export coverage (`erase-user-record.ts`
 * and `user-records-export.ts`), and static Clean Architecture purity check for PR 5.1.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam.rivera@example.com).
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => vi.importActual('firebase-admin/firestore'));
vi.mock('../../../services/outreach/outreach-intelligence.js', () => ({
  eraseUserOutreachData: vi.fn(async () => undefined),
}));
vi.mock('../../../services/platform/erasure-keys.js', () => ({
  gatherErasureKeys: async () => ({ linkedUserIds: [] }),
  keepStripeCustomersForCleanup: async () => undefined,
}));

import {
  eraseUserRecord,
  findUserRecordRemnants,
} from '../../../services/platform/erase-user-record.js';
import {
  EXPORTED_STORES,
  KNOWN_USER_STORES,
  ExportBudget,
  exportUserRecords,
} from '../../../services/platform/user-records-export.js';
import type { OwnedStore } from '../../../services/platform/user-stores.js';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import {
  DREAM_SCHEMA_VERSION,
  EMPTY_DREAM_COUNTS,
  buildPeriodKey,
  deriveDreamRunId,
  firestoreDreamRunsStore,
  runDreamCadence,
  toDreamRunRecord,
} from '../index.js';
import {
  FLAG_ON,
  UID_MIA,
  UID_SAM,
  createMicroPort,
  createSafetyPort,
  makeClaim,
} from './dream-test-fixtures.js';

const BOGLE_ONLY_STORE: readonly OwnedStore[] = [{ collection: 'bogle_users', doc: 'uid' }];

function createInMemoryFirestore(seed: Record<string, Record<string, unknown>>) {
  const docs = new Map<string, Record<string, unknown>>(
    Object.entries(seed).map(([k, v]) => [k, structuredClone(v)])
  );
  const deletedPaths: string[] = [];
  const under = (path: string) => [...docs.keys()].filter((p) => p.startsWith(`${path}/`));

  const snap = (path: string) => ({
    id: path.split('/').pop() ?? '',
    exists: docs.has(path),
    ref: docRef(path),
    data: () => (docs.has(path) ? structuredClone(docs.get(path)) : undefined),
  });

  function colRef(path: string): Record<string, unknown> {
    const query = (maxLimit = Infinity): Record<string, unknown> => ({
      where: () => query(maxLimit),
      orderBy: () => query(maxLimit),
      startAfter: () => query(maxLimit),
      limit: (n: number) => query(n),
      listDocuments: async () => [],
      doc: (id: string) => docRef(`${path}/${id}`),
      get: async () => {
        const direct = [...docs.keys()]
          .filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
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
      update: async (patch: Record<string, unknown>) => {
        if (!docs.has(path)) throw Object.assign(new Error('NOT_FOUND'), { code: 5 });
        docs.set(path, { ...docs.get(path), ...patch });
      },
      collection: (sub: string) => colRef(`${path}/${sub}`),
      listCollections: async () =>
        [...new Set(under(path).map((p) => p.slice(path.length + 1).split('/')[0]))].map((id) => ({
          id,
        })),
    };
  }

  const db = {
    doc: (path: string) => docRef(path),
    collection: (path: string) => colRef(path),
    recursiveDelete: async (ref: { path: string }) => {
      deletedPaths.push(ref.path);
      for (const p of [ref.path, ...under(ref.path)]) docs.delete(p);
    },
  } as unknown as FirebaseFirestore.Firestore;

  return { db, docs, deletedPaths };
}

describe('dream_runs zero-PII schema parser', () => {
  const validPeriod = buildPeriodKey('nightly', '2026-12-09')!;
  const runId = deriveDreamRunId('nightly', UID_SAM, validPeriod);
  const validPayload = {
    v: DREAM_SCHEMA_VERSION,
    userId: UID_SAM,
    cadence: 'nightly',
    periodKey: validPeriod,
    status: 'completed',
    skipReason: null,
    errorName: null,
    startedAt: '2026-12-09T07:30:00.000Z',
    completedAt: '2026-12-09T07:30:01.000Z',
    durationMs: 1000,
    counts: EMPTY_DREAM_COUNTS,
  };

  it('accepts strictly valid zero-PII records and rejects any extra/PII or malformed fields', () => {
    expect(toDreamRunRecord(runId, validPayload)).not.toBeNull();
    // Reject any extra PII-bearing fields
    expect(
      toDreamRunRecord(runId, { ...validPayload, summary: 'Sam Rivera walked Biscuit' })
    ).toBeNull();
    expect(
      toDreamRunRecord(runId, { ...validPayload, transcript: 'Call Mia at 555-0142' })
    ).toBeNull();
    expect(toDreamRunRecord(runId, { ...validPayload, claimValue: 'Austin' })).toBeNull();
    // Reject non-numeric counts
    expect(
      toDreamRunRecord(runId, {
        ...validPayload,
        counts: { ...EMPTY_DREAM_COUNTS, claimsReplayed: 'Sam Rivera' },
      })
    ).toBeNull();
    // Reject invalid period keys
    expect(buildPeriodKey('nightly', '2026-02-30')).toBeNull();
    expect(buildPeriodKey('weekly', '2026-W99')).toBeNull();
    // Reject PII in errorName
    expect(
      toDreamRunRecord(runId, {
        ...validPayload,
        status: 'failed',
        errorName: 'Error: Sam Rivera 555-0142',
      })
    ).toBeNull();
  });
});

describe('dream_runs erasure & export coverage', () => {
  it('registers dream_runs in erase-user-record.ts and user-records-export.ts and erases cleanly', async () => {
    expect(EXPORTED_STORES.bogle_users ?? []).toContain('dream_runs');
    expect(KNOWN_USER_STORES).toContain('bogle_users/{uid}/dream_runs');

    const samRunId = deriveDreamRunId('micro', UID_SAM, 'micro:call_sam_1');
    const miaRunId = deriveDreamRunId('micro', UID_MIA, 'micro:call_mia_1');
    const seed: Record<string, Record<string, unknown>> = {
      [`bogle_users/${UID_SAM}`]: { displayName: 'Sam Rivera' },
      [`bogle_users/${UID_MIA}`]: { displayName: 'Mia' },
      [`bogle_users/${UID_SAM}/dream_runs/${samRunId}`]: {
        v: DREAM_SCHEMA_VERSION,
        userId: UID_SAM,
        cadence: 'micro',
        periodKey: 'micro:call_sam_1',
        status: 'completed',
      },
      [`bogle_users/${UID_MIA}/dream_runs/${miaRunId}`]: {
        v: DREAM_SCHEMA_VERSION,
        userId: UID_MIA,
        cadence: 'micro',
        periodKey: 'micro:call_mia_1',
        status: 'completed',
      },
    };

    const { db, docs } = createInMemoryFirestore(seed);
    const exported = await exportUserRecords(UID_SAM, new ExportBudget(), db);
    expect(exported['bogle_users/{uid}/dream_runs']).toHaveLength(1);

    const remnants = await findUserRecordRemnants(db, UID_SAM, BOGLE_ONLY_STORE);
    expect(remnants).toContain('bogle_users/{uid}/dream_runs');

    await eraseUserRecord(UID_SAM, db, BOGLE_ONLY_STORE, []);
    expect(docs.has(`bogle_users/${UID_SAM}/dream_runs/${samRunId}`)).toBe(false);
    expect(docs.has(`bogle_users/${UID_MIA}/dream_runs/${miaRunId}`)).toBe(true);
    expect(await findUserRecordRemnants(db, UID_SAM, BOGLE_ONLY_STORE)).toEqual([]);
  });

  it('refuses to write dream_runs when bogle_users/{uid} is erasing or deleted before commit', async () => {
    for (const [label, userDoc] of [
      ['erasing_flag', { erasing: true }],
      ['deleted_doc', null],
    ] as const) {
      const fake = fakeFirestore();
      if (userDoc !== null) fake.docs.set(`bogle_users/${UID_SAM}`, userDoc);
      const runsStore = firestoreDreamRunsStore(fake.db);
      const safetyPort = createSafetyPort({ isAccountErased: false });
      const periodKey = `micro:call_race_${label}`;
      const runId = deriveDreamRunId('micro', UID_SAM, periodKey);
      const microPort = createMicroPort({
        callId: `call_race_${label}`,
        endedAtIso: '2026-12-09T10:00:00.000Z',
        claims: [makeClaim({ id: 'clm_race' })],
        hyperedges: [],
      });

      await runDreamCadence(
        { runsStore, safetyPort, microPort },
        { cadence: 'micro', userId: UID_SAM, callId: `call_race_${label}`, periodKey },
        { env: FLAG_ON, now: () => new Date('2026-12-09T10:03:00.000Z') }
      );

      expect(fake.docs.has(`bogle_users/${UID_SAM}/dream_runs/${runId}`), label).toBe(false);
      expect(fake.stats.writes, label).toBe(0);
    }
  });
});

describe('Static Clean Architecture memory-purity check for src/intelligence/dreaming/', () => {
  const DREAMING_ROOT = join(__dirname, '..');

  function walkProductionTs(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== '__tests__') walkProductionTs(full, out);
      } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
        out.push(full);
      }
    }
    return out;
  }

  it('forbids @google-cloud/firestore and vendor SDK imports outside adapters/firestore/', () => {
    const files = walkProductionTs(DREAMING_ROOT);
    const forbidden = /@google-cloud\/firestore|firebase-admin|firestore-utils/;
    const importers: string[] = [];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      if (forbidden.test(content)) {
        importers.push(file.slice(DREAMING_ROOT.length + 1));
      }
    }

    expect(importers.sort()).toEqual(['adapters/firestore/dream-runs-store.ts']);
  });
});

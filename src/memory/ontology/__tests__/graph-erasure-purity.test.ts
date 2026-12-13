/**
 * Erasure, export, and Clean Architecture memory-purity tests for PR 2.2:
 * - All 7 `ontology_*` subcollections + `dream_runs` registered in `erase-user-record.ts`
 *   (remnants detection + explicit Tier-0 erasure leaving other users untouched)
 * - All 7 `ontology_*` subcollections + `dream_runs` registered in `user-records-export.ts`
 *   (`EXPORTED_STORES.bogle_users`, `KNOWN_USER_STORES`, and live `exportUserRecords`)
 * - Static memory-purity invariant: zero `@google-cloud/firestore` imports outside `adapters/`
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, example.com).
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
  exportUserRecords,
  ExportBudget,
} from '../../../services/platform/user-records-export.js';
import type { OwnedStore } from '../../../services/platform/user-stores.js';

const ALL_ONTOLOGY_SUBCOLLECTIONS = [
  'ontology_entities',
  'ontology_edges',
  'ontology_hyperedges',
  'ontology_topics',
  'ontology_predictions',
  'ontology_concepts',
  'ontology_snapshots',
  'dream_runs',
] as const;

const BOGLE_ONLY_STORE: readonly OwnedStore[] = [{ collection: 'bogle_users', doc: 'uid' }];
const UID = 'u-sam-rivera';
const OTHER_UID = 'u-mia-other';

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

describe('Erasure coverage for all ontology_* and dream_runs subcollections', () => {
  it('detects every ontology_* and dream_runs subcollection as a remnant and erases them cleanly', async () => {
    const seed: Record<string, Record<string, unknown>> = {
      [`bogle_users/${UID}`]: { displayName: 'Sam Rivera' },
      [`bogle_users/${OTHER_UID}`]: { displayName: 'Mia' },
    };
    for (const sub of ALL_ONTOLOGY_SUBCOLLECTIONS) {
      seed[`bogle_users/${UID}/${sub}/doc_1`] = { userId: UID, kind: sub };
      seed[`bogle_users/${OTHER_UID}/${sub}/doc_1`] = { userId: OTHER_UID, kind: sub };
    }

    const { db, docs, deletedPaths } = createInMemoryFirestore(seed);
    const remnantsBefore = await findUserRecordRemnants(db, UID, BOGLE_ONLY_STORE);
    for (const sub of ALL_ONTOLOGY_SUBCOLLECTIONS) {
      expect(remnantsBefore).toContain(`bogle_users/{uid}/${sub}`);
    }

    await eraseUserRecord(UID, db, BOGLE_ONLY_STORE, []);

    const rootIdx = deletedPaths.indexOf(`bogle_users/${UID}`);
    expect(rootIdx).toBeGreaterThanOrEqual(ALL_ONTOLOGY_SUBCOLLECTIONS.length);
    for (const sub of ALL_ONTOLOGY_SUBCOLLECTIONS) {
      const expectedPath = `bogle_users/${UID}/${sub}/doc_1`;
      expect(deletedPaths).toContain(expectedPath);
      expect(deletedPaths.indexOf(expectedPath)).toBeLessThan(rootIdx);
      expect(docs.has(expectedPath)).toBe(false);
      expect(docs.has(`bogle_users/${OTHER_UID}/${sub}/doc_1`)).toBe(true);
    }

    expect(await findUserRecordRemnants(db, UID, BOGLE_ONLY_STORE)).toEqual([]);
  });
});

describe('Export coverage for all ontology_* and dream_runs subcollections', () => {
  it('registers all 8 subcollections in EXPORTED_STORES and KNOWN_USER_STORES and exports them', async () => {
    const bogleExported = EXPORTED_STORES.bogle_users ?? [];
    for (const sub of ALL_ONTOLOGY_SUBCOLLECTIONS) {
      expect(bogleExported).toContain(sub);
      expect(KNOWN_USER_STORES).toContain(`bogle_users/{uid}/${sub}`);
    }

    const seed: Record<string, Record<string, unknown>> = {
      [`bogle_users/${UID}`]: { displayName: 'Sam Rivera' },
    };
    for (const sub of ALL_ONTOLOGY_SUBCOLLECTIONS) {
      seed[`bogle_users/${UID}/${sub}/doc_1`] = { userId: UID, marker: sub };
    }

    const { db } = createInMemoryFirestore(seed);
    const exported = await exportUserRecords(UID, new ExportBudget(), db);
    for (const sub of ALL_ONTOLOGY_SUBCOLLECTIONS) {
      const label = `bogle_users/{uid}/${sub}`;
      expect(exported[label]).toEqual([{ id: 'doc_1', userId: UID, marker: sub }]);
    }
  });
});

describe('Static Clean Architecture memory-purity check', () => {
  const ONTOLOGY_ROOT = join(__dirname, '..');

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

  it('forbids @google-cloud/firestore and vendor SDK imports outside adapters/', () => {
    const files = walkProductionTs(ONTOLOGY_ROOT);
    const forbidden = /@google-cloud\/firestore|firebase-admin|firestore-utils/;
    const importers: string[] = [];

    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      if (forbidden.test(content)) {
        importers.push(file.slice(ONTOLOGY_ROOT.length + 1));
      }
    }

    expect(importers.length).toBeGreaterThan(0);
    expect(importers.every((file) => file.startsWith('adapters/firestore/'))).toBe(true);
    expect(importers).toContain('adapters/firestore/entity-store.ts');
    expect(importers).toContain('adapters/firestore/graph-store.ts');
    expect(importers).toContain('adapters/firestore/prediction-store.ts');
    expect(importers).toContain('adapters/firestore/ego-snapshot-store.ts');
  });
});

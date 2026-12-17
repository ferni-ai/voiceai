/**
 * MEMORY_VALIDITY on contradiction (#4664): a fact a newer one replaces is
 * closed (invalidAt), never deleted. Fictional caller and invented lines.
 */
import { describe, expect, it, vi } from 'vitest';

type Op = { op: 'update' | 'delete' | 'set'; path: string; data?: Record<string, unknown> };
const batchState = vi.hoisted(() => ({ ops: [] as Op[], commits: 0 }));
// The real cleanForFirestore runs, so the store's undefined handling is what's tested.
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => {
  const ref = (path: string): Record<string, unknown> => ({
    path,
    collection: (c: string) => ({ doc: (d: string) => ref(`${path}/${c}/${d}`) }),
  });
  return {
    ...(await importOriginal<typeof import('../../../utils/firestore-utils.js')>()),
    getFirestoreDb: () => ({
      collection: (c: string) => ({ doc: (d: string) => ref(`${c}/${d}`) }),
      batch: () => {
        const staged: Op[] = [];
        return {
          update: (r: { path: string }, data: Record<string, unknown>) =>
            staged.push({ op: 'update', path: r.path, data }),
          delete: (r: { path: string }) => staged.push({ op: 'delete', path: r.path }),
          set: (r: { path: string }, data: Record<string, unknown>) =>
            staged.push({ op: 'set', path: r.path, data }),
          commit: async () => {
            batchState.commits += 1;
            batchState.ops.push(...staged);
          },
        };
      },
    }),
  };
});

import { firestoreSupersessionStore } from '../../storage/supersession-store.js';
import {
  supersedeNewFacts,
  type StoredFact,
  type SupersessionStore,
} from '../fact-supersession.js';

type SupersessionMark = Parameters<SupersessionStore['markSuperseded']>[1][number];

/** "Moving next month", told Dec 7, dated January on the caller's calendar (Tokyo). */
const moving: StoredFact = {
  id: 'f-moving',
  entityName: 'User',
  key: 'move',
  value: 'Moving to a new apartment next month',
  extractedAt: '2026-12-07T01:05:00.000Z',
  validAt: '2026-12-31T15:00:00.000Z',
  invalidAt: '2027-01-31T15:00:00.000Z',
};
/** "We moved", told Jan 4. */
const moved: StoredFact = {
  id: 'f-moved',
  entityName: 'User',
  key: 'home',
  value: 'Moved into the new apartment on Juniper Street',
  extractedAt: '2027-01-04T03:00:00.000Z',
};

/** An in-memory store: marks are applied as the Firestore store applies them. */
function memoryStore(facts: StoredFact[]): SupersessionStore & { marks: SupersessionMark[] } {
  const marks: SupersessionMark[] = [];
  return {
    marks,
    facts: async () => [...facts].sort((a, b) => (a.extractedAt < b.extractedAt ? 1 : -1)),
    async markSuperseded(_userId, m, at) {
      marks.push(...m);
      for (const { id, invalidAt } of m) {
        const f = facts.find((x) => x.id === id)!;
        Object.assign(f, { supersededAt: at }, invalidAt ? { invalidAt } : {});
      }
    },
    cursor: async () => undefined,
    setCursor: async () => undefined,
  };
}

const run = (store: SupersessionStore, validity?: boolean) =>
  supersedeNewFacts('riley-test', {
    store,
    llm: async () => '[{"older": "O1", "newer": "N1"}]',
    since: new Date('2027-01-04T00:00:00Z'),
    now: new Date('2027-01-04T03:10:00Z'),
    validity,
  });

describe('"moving next month", then "we moved"', () => {
  it('closes the first fact when the move was learned, and keeps it', async () => {
    const facts = [{ ...moving }, { ...moved }];
    const store = memoryStore(facts);
    expect(await run(store, true)).toBe(1);
    expect(store.marks).toEqual([
      { id: 'f-moving', by: 'f-moved', invalidAt: '2027-01-04T03:00:00.000Z' },
    ]);
    expect(facts.map((f) => f.id)).toEqual(['f-moving', 'f-moved']);
    expect(facts[0]).toMatchObject({ invalidAt: '2027-01-04T03:00:00.000Z' });
    expect(facts[0]!.invalidAt! < moving.invalidAt!).toBe(true); // earlier than its own end
  });

  it('MEMORY_VALIDITY off: the same mark, with no invalidAt', async () => {
    const facts = [{ ...moving }, { ...moved }];
    const store = memoryStore(facts);
    await run(store, false);
    expect(store.marks).toEqual([{ id: 'f-moving', by: 'f-moved' }]);
    expect(facts[0]!.invalidAt).toBe(moving.invalidAt); // untouched
  });
});

describe('the Firestore store closes, never deletes', () => {
  const path = 'bogle_users/riley-test/dynamic_facts/f-moving';
  const at = '2027-01-04T03:10:00.000Z';

  it('a mark with invalidAt is one committed update carrying it', async () => {
    batchState.ops.length = 0;
    batchState.commits = 0;
    const mark = { id: 'f-moving', by: 'f-moved', invalidAt: '2027-01-04T03:00:00.000Z' };
    await firestoreSupersessionStore.markSuperseded('riley-test', [mark], at);
    expect(batchState.commits).toBe(1);
    expect(batchState.ops).toEqual([
      {
        op: 'update',
        path,
        data: { supersededAt: at, supersededBy: 'f-moved', invalidAt: mark.invalidAt },
      },
    ]);
  });

  it('a mark without one writes what it wrote before and commits', async () => {
    batchState.ops.length = 0;
    batchState.commits = 0;
    await firestoreSupersessionStore.markSuperseded('riley-test', [{ id: 'f-moving', by: 'f-moved' }], at); // prettier-ignore
    expect(batchState.commits).toBe(1);
    // Strict: no invalidAt key at all, not even an undefined one.
    expect(batchState.ops).toStrictEqual([
      { op: 'update', path, data: { supersededAt: at, supersededBy: 'f-moved' } },
    ]);
  });
});

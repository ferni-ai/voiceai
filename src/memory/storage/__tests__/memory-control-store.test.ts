/**
 * The Firestore memory-control store (memory-control-store.ts) against an in-memory Firestore: a fact
 * forgotten or corrected in the app leaves the indexes per-turn memory search
 * reads (not only the fact list), and a correction is one write, both halves
 * or neither. Writes outside a batch apply at once, so a non-atomic correction
 * would show here as half a write.
 */
import { FieldValue } from '@google-cloud/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const removed: string[] = [];
vi.mock('../../retrieval/conversation-index.js', () => ({
  removeConversationDocument: async (id: string) => {
    removed.push(`conversation:${id}`);
  },
}));
vi.mock('../../retrieval/semantic-memory-search.js', () => ({
  removeIndexedMemory: async (source: string, id: string) => {
    removed.push(`semantic:${source}_${id}`);
  },
}));

type Data = Record<string, unknown>;
/** An update as Firestore applies it: FieldValue.delete() removes the field. */
function patched(prev: Data | undefined, patch: Data): Data {
  const out = { ...prev, ...patch };
  for (const [k, v] of Object.entries(patch)) {
    if (v instanceof FieldValue && v.isEqual(FieldValue.delete())) delete out[k];
  }
  return out;
}
const db = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  failCommit: false,
  limits: [] as number[],
}));

function docRef(path: string) {
  return {
    path,
    get: async () => ({
      id: path.split('/').pop()!,
      exists: db.docs.has(path),
      data: () => db.docs.get(path),
    }),
    update: async (patch: Data) => {
      db.docs.set(path, patched(db.docs.get(path), patch));
    },
    create: async (data: Data) => {
      if (db.docs.has(path)) throw new Error('exists');
      db.docs.set(path, data);
    },
  };
}
type Row = [string, Data];
/** A Firestore query over the docs right under `path`: where (==), orderBy (one field), limit. */
function query(path: string, rows: (all: Row[]) => Row[] = (all) => all) {
  const run = (): Row[] =>
    rows(
      [...db.docs.entries()].filter(
        ([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/')
      ) as Row[]
    );
  return {
    get: async () => ({
      docs: run().map(([p, data]) => ({ id: p.split('/').pop()!, data: () => data })),
    }),
    where: (field: string, _op: string, value: unknown) =>
      query(path, (all) => rows(all).filter(([, d]) => d[field] === value)),
    // like Firestore, ordering by a field leaves out docs without it
    orderBy: (field: string, dir: string) =>
      query(path, (all) =>
        rows(all)
          .filter(([, d]) => d[field] !== undefined)
          .sort(
            ([, a], [, b]) =>
              (dir === 'desc' ? -1 : 1) * String(a[field]).localeCompare(String(b[field]))
          )
      ),
    limit: (n: number) => {
      db.limits.push(n);
      return query(path, (all) => rows(all).slice(0, n));
    },
    // a cursor after one doc, in the same order the unordered query reads
    startAfter: (after: { id: string }) =>
      query(path, (all) => {
        const r = rows(all);
        return r.slice(r.findIndex(([p]) => p.split('/').pop() === after.id) + 1);
      }),
  };
}
function collection(path: string) {
  return {
    ...query(path),
    doc: (id: string) => ({
      ...docRef(`${path}/${id}`),
      collection: (c: string) => collection(`${path}/${id}/${c}`),
    }),
  };
}
vi.mock('../../../utils/firestore-utils.js', () => ({
  cleanForFirestore: (d: Data) =>
    Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)),
  getFirestoreDb: () => ({
    collection,
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: { path: string }) => Promise<unknown>;
        set: (ref: { path: string }, data: Data) => void;
      }) => Promise<T>
    ): Promise<T> =>
      fn({
        get: (ref) => docRef(ref.path).get(),
        set: (ref, data) => {
          db.docs.set(ref.path, { ...db.docs.get(ref.path), ...data });
        },
      }),
    batch: () => {
      const ops: Array<() => void> = [];
      return {
        update: (ref: { path: string }, patch: Data) =>
          ops.push(() => db.docs.set(ref.path, patched(db.docs.get(ref.path), patch))),
        set: (ref: { path: string }, data: Data) => ops.push(() => db.docs.set(ref.path, data)),
        create: (ref: { path: string }, data: Data) =>
          ops.push(() => {
            if (db.docs.has(ref.path)) throw new Error('exists');
            db.docs.set(ref.path, data);
          }),
        commit: async () => {
          if (db.failCommit) throw new Error('commit failed');
          for (const op of ops) op();
        },
      };
    },
  }),
}));

const { correctRemembered, forgetRemembered, listRemembered } =
  await import('../../recall/memory-control.js');
const { firestoreMemoryControlStore: store } = await import('../memory-control-store.js');
const { RECALL_READS } = await import('../../recall/memory-control.js');

const FACTS = 'bogle_users/u1/dynamic_facts';
const dog = {
  entityName: 'Biscuit',
  key: 'breed',
  value: 'golden retriever',
  confidence: 0.9,
  extractedAt: '2026-10-05T18:00:00Z',
  syncedToSpanner: true,
};

beforeEach(() => {
  removed.length = 0;
  db.docs.clear();
  db.failCommit = false;
  db.docs.set(`${FACTS}/dog`, { ...dog });
});

describe('forgetting a fact in the app', () => {
  it('takes it out of the memory index and the graph copy, not only the list', async () => {
    expect(await forgetRemembered('u1', 'dog', store, new Date('2026-10-11T12:00:00Z'))).toBe(true);
    expect(db.docs.get(`${FACTS}/dog`)).toMatchObject({
      forgottenAt: '2026-10-11T12:00:00.000Z',
      syncedToSpanner: false, // the next graph sync removes the copy it made
    });
    expect(removed).toEqual(['conversation:fact_dog', 'semantic:fact_fact_u1_dog']);
  });
});

describe('a stored vector (RECALL_VECTOR_INDEX)', () => {
  it('is deleted in the write that forgets or corrects the fact, so a vector search misses it', async () => {
    const withVector = { ...dog, embedding: FieldValue.vector([0.1, 0.2]) };
    db.docs.set(`${FACTS}/dog`, { ...withVector });
    expect(await forgetRemembered('u1', 'dog', store)).toBe(true);
    expect(db.docs.get(`${FACTS}/dog`)).not.toHaveProperty('embedding');
    expect(db.docs.get(`${FACTS}/dog`)).toHaveProperty('forgottenAt');

    db.docs.set(`${FACTS}/dog`, { ...withVector });
    const result = await correctRemembered('u1', 'dog', 'labradoodle', store);
    expect(result.kind).toBe('corrected');
    expect(db.docs.get(`${FACTS}/dog`)).not.toHaveProperty('embedding');
    expect(db.docs.get(`${FACTS}/dog`)).toHaveProperty('correctedBy');
  });
});

describe('correcting a fact in the app', () => {
  it('takes the wrong one out of the indexes and writes the right one', async () => {
    const at = new Date('2026-10-11T12:00:00Z');
    const result = await correctRemembered('u1', 'dog', 'labradoodle', store, at);
    expect(result.kind).toBe('corrected');
    const newId = result.kind === 'corrected' ? result.fact.id : '';
    expect(db.docs.get(`${FACTS}/dog`)).toMatchObject({
      forgottenAt: at.toISOString(),
      correctedBy: newId,
      syncedToSpanner: false,
    });
    expect(db.docs.get(`${FACTS}/${newId}`)).toMatchObject({
      value: 'labradoodle',
      corrects: 'dog',
      syncedToSpanner: false, // or the graph sync never picks the corrected fact up
    });
    expect(removed).toEqual(['conversation:fact_dog', 'semantic:fact_fact_u1_dog']);
  });

  it('writes neither half when the write fails, and leaves the indexes alone', async () => {
    db.failCommit = true;
    await expect(correctRemembered('u1', 'dog', 'labradoodle', store)).rejects.toThrow(
      'commit failed'
    );
    expect([...db.docs.keys()]).toEqual([`${FACTS}/dog`]); // no corrected fact
    expect(db.docs.get(`${FACTS}/dog`)).toEqual(dog); // the old one still live
    expect(removed).toEqual([]);
  });
});

describe('listing facts', () => {
  const fact = (n: number, extractedAt?: string) => ({
    entityName: 'User',
    key: `k${n}`,
    value: `v${n}`,
    confidence: 0.9,
    ...(extractedAt && { extractedAt }),
  });

  it('reads what recall reads: the newest RECALL_READS dated facts', async () => {
    db.docs.clear();
    // ids in the opposite order to their dates: an id-ordered read would get the oldest
    for (let n = 0; n < RECALL_READS + 20; n++) {
      const day = String(1 + (n % 28)).padStart(2, '0');
      const month = String(1 + Math.floor(n / 28)).padStart(2, '0');
      db.docs.set(
        `${FACTS}/a${String(999 - n).padStart(3, '0')}`,
        fact(n, `2026-${month}-${day}T00:00:00Z`)
      );
    }
    db.docs.set(`${FACTS}/undated`, fact(999));
    const listed = await listRemembered('u1', store);
    expect(listed).toHaveLength(RECALL_READS);
    expect(listed.map((f) => f.detail)).toContain(`k${RECALL_READS + 19}: v${RECALL_READS + 19}`);
    expect(listed.map((f) => f.detail)).not.toContain('k0: v0');
    expect(listed.map((f) => f.id)).not.toContain('undated'); // as recall: dated ones exist
  });

  it('lists undated facts when none is dated, as recall does', async () => {
    db.docs.clear();
    db.docs.set(`${FACTS}/old`, fact(1));
    expect((await listRemembered('u1', store)).map((f) => f.id)).toEqual(['old']);
  });
});

describe('a fact stored more than once', () => {
  const copy = { ...dog, confidence: 0.6, extractedAt: '2026-09-01T00:00:00Z' };

  it('a correction forgets every copy of the wrong one, in one write', async () => {
    db.docs.set(`${FACTS}/dogCopy`, { ...copy });
    const result = await correctRemembered('u1', 'dog', 'labradoodle', store);
    const newId = result.kind === 'corrected' ? result.fact.id : '';
    for (const id of ['dog', 'dogCopy']) {
      expect(db.docs.get(`${FACTS}/${id}`)).toMatchObject({ correctedBy: newId });
    }
    expect((await listRemembered('u1', store)).map((f) => f.detail)).toEqual([
      'breed: labradoodle',
    ]);
  });

  it('a forget that failed on a copy finishes when retried', async () => {
    db.docs.set(`${FACTS}/dogCopy`, { ...copy });
    db.docs.set(`${FACTS}/dog`, { ...dog, forgottenAt: '2026-10-11T00:00:00Z' }); // first try
    expect(await forgetRemembered('u1', 'dog', store)).toBe(true);
    expect(db.docs.get(`${FACTS}/dogCopy`)!.forgottenAt).toBeDefined();
    expect(await forgetRemembered('u1', 'dog', store)).toBe(false); // nothing live left
  });
});

describe('a canonical fact past the first page of the collection', () => {
  const CANON = 'bogle_users/u1/facts';
  const GENERATION = 'bogle_users/u1/memory_state/forgotten';
  const canon = (n: number, lastConfirmedAt: string) => ({
    subjectId: 'user',
    attribute: 'hobby',
    value: `hobby ${n}`,
    confidence: 0.9,
    learnedAt: lastConfirmedAt,
    lastConfirmedAt,
  });
  const target = { ...canon(999, '2026-12-01T00:00:00Z'), value: 'pottery' };

  beforeEach(() => {
    db.docs.clear();
    // 500 older facts first, so an unordered first page of 500 ends before the target
    for (let n = 0; n < 500; n++) {
      db.docs.set(`${CANON}/c${String(n).padStart(3, '0')}`, canon(n, '2026-01-01T00:00:00Z'));
    }
    db.docs.set(`${CANON}/zz-target`, { ...target });
    db.docs.set(`${CANON}/zz-copy`, { ...target, lastConfirmedAt: '2026-11-01T00:00:00Z' });
  });

  it('R1: forgetting it by id forgets it and its copy, and bumps the generation', async () => {
    expect(await forgetRemembered('u1', 'zz-target', store)).toBe(true);
    expect(db.docs.get(`${CANON}/zz-target`)).toHaveProperty('forgottenAt');
    expect(db.docs.get(`${CANON}/zz-copy`)).toHaveProperty('forgottenAt');
    expect(db.docs.get(`${CANON}/c000`)).not.toHaveProperty('forgottenAt');
    // the bump writes the doc (its number also counts bumps seen earlier in this process)
    expect(db.docs.get(GENERATION)).toMatchObject({ generation: expect.any(Number) });
  });

  it('R2: a forget that matches no stored doc writes nothing and leaves the generation alone', async () => {
    expect(await forgetRemembered('u1', 'no-such-fact', store)).toBe(false);
    const ghost = { entityName: 'user', key: 'hobby', value: 'juggling', _canonicalDocId: 'ghost' };
    expect(await store.forget('u1', 'ghost', ghost, '2026-12-17T00:00:00Z')).toBe(false);
    expect(db.docs.has(GENERATION)).toBe(false);
  });

  it('correcting it by id supersedes it and writes the right one', async () => {
    const result = await correctRemembered('u1', 'zz-target', 'ceramics', store);
    expect(result.kind).toBe('corrected');
    const newId = result.kind === 'corrected' ? result.fact.id : '';
    expect(db.docs.get(`${CANON}/zz-target`)).toMatchObject({ supersededBy: newId });
    expect(db.docs.get(`${CANON}/zz-copy`)).toMatchObject({ supersededBy: newId });
  });

  it('a correction with no stored copy of the wrong fact writes nothing', async () => {
    const right = { id: 'f_new', data: { entityName: 'user', key: 'hobby', value: 'ceramics' } };
    expect(await store.correct('u1', ['ghost'], right, '2026-12-17T00:00:00Z')).toBe(false);
    expect(db.docs.has(`${FACTS}/f_new`)).toBe(false);
    expect(db.docs.has(GENERATION)).toBe(false);
  });

  it('says the match is partial when the scan stops at its cap', async () => {
    const { findMatchingCanonicalDocsInCollection } = await import('../canonical-fact-sync.js');
    const col = collection(CANON) as unknown as FirebaseFirestore.CollectionReference;
    const entry = [{ id: 'zz-target', data: { entityName: 'user', value: 'pottery' } }];
    const capped = await findMatchingCanonicalDocsInCollection(col, entry, 500);
    expect(capped.complete).toBe(false);
    expect(capped.matches.map((m) => m.id)).toEqual(['zz-target']); // read by id; the copy is past the cap
    const full = await findMatchingCanonicalDocsInCollection(col, entry);
    expect(full.complete).toBe(true);
    expect(full.matches.map((m) => m.id).sort()).toEqual(['zz-copy', 'zz-target']);
  });
});

describe('a canonical collection larger than the scan cap', () => {
  const CANON = 'bogle_users/u1/facts';
  const GENERATION = 'bogle_users/u1/memory_state/forgotten';
  const target = {
    subjectId: 'user',
    attribute: 'hobby',
    value: 'pottery',
    confidence: 0.9,
    lastConfirmedAt: '2026-12-01T00:00:00Z',
  };

  beforeEach(async () => {
    db.docs.clear();
    // a full cap (CANONICAL_MATCH_SCAN_CAP in canonical-fact-sync.ts, 5000) of other facts before the
    // target's copy: the scan stops before reaching it. A higher cap reaches the target and R5/R6 go red.
    for (let n = 0; n < 5000; n++) {
      db.docs.set(`${CANON}/c${String(n).padStart(4, '0')}`, { ...target, value: `hobby ${n}` });
    }
    db.docs.set(`${CANON}/zz-target`, { ...target });
    db.docs.set(`${CANON}/zz-copy`, { ...target, lastConfirmedAt: '2026-11-01T00:00:00Z' });
  });

  it('R5: a forget whose copies could not all be found throws and writes nothing', async () => {
    const { CanonicalScanIncompleteError } = await import('../canonical-fact-sync.js');
    await expect(forgetRemembered('u1', 'zz-target', store)).rejects.toBeInstanceOf(
      CanonicalScanIncompleteError
    );
    expect(db.docs.get(`${CANON}/zz-target`)).not.toHaveProperty('forgottenAt');
    expect(db.docs.get(`${CANON}/zz-copy`)).not.toHaveProperty('forgottenAt');
    expect(db.docs.has(GENERATION)).toBe(false);
  });

  it('R6: a correction whose wrong copies could not all be found throws and writes nothing', async () => {
    const { CanonicalScanIncompleteError } = await import('../canonical-fact-sync.js');
    const before = db.docs.size;
    await expect(correctRemembered('u1', 'zz-target', 'ceramics', store)).rejects.toBeInstanceOf(
      CanonicalScanIncompleteError
    );
    expect(db.docs.get(`${CANON}/zz-target`)).not.toHaveProperty('supersededBy');
    expect(db.docs.size).toBe(before); // no corrected fact, no generation doc
  });
});

/**
 * A stored GDPR export goes with the account, and expires on its own.
 *
 * Runs the REAL gdpr-export-store and eraseUserRecord. Firestore is a Map with only the
 * calls they make: documents by path with subcollections, where '==' / '<', limit, and
 * recursiveDelete. Stored values keep their class, so a Timestamp stays a Timestamp.
 */
import { Timestamp } from '@google-cloud/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown>;
const fs = vi.hoisted(() => {
  const docs = new Map<string, Doc>();
  const under = (path: string) => [...docs.keys()].filter((p) => p.startsWith(`${path}/`));
  const ref = (path: string): Record<string, unknown> => ({
    path,
    id: path.split('/').pop(),
    collection: (name: string) => coll(`${path}/${name}`),
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    set: async (data: Doc) => void docs.set(path, data),
    delete: async () => void docs.delete(path),
  });
  const inColl = (name: string, p: string) =>
    p.startsWith(`${name}/`) && !p.slice(name.length + 1).includes('/');
  const holds = (d: Doc, [f, op, v]: [string, string, unknown]) =>
    op === '==' ? d[f] === v : op === '<' ? (d[f] as number) < (v as number) : false;
  const coll = (name: string) => {
    const query = (conds: Array<[string, string, unknown]>, max = Infinity) => ({
      where: (f: string, op: string, v: unknown) => query([...conds, [f, op, v]], max),
      limit: (n: number) => query(conds, n),
      get: async () => {
        const hits = [...docs.entries()]
          .filter(([p, d]) => inColl(name, p) && conds.every((c) => holds(d, c)))
          .slice(0, max)
          .map(([p]) => ({ id: p.split('/').pop(), ref: ref(p), data: () => docs.get(p) }));
        return { empty: hits.length === 0, size: hits.length, docs: hits };
      },
    });
    return { doc: (id: string) => ref(`${name}/${id}`), ...query([]) };
  };
  const db = {
    collection: coll,
    recursiveDelete: async (r: { path: string }) => {
      for (const p of [r.path, ...under(r.path)]) docs.delete(p);
    },
  };
  return { docs, db };
});
vi.mock('../durable-firestore.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../durable-firestore.js')>()),
  getDurableFirestore: () => fs.db,
}));
vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/firestore-utils.js')>()),
  getFirestoreDb: () => fs.db,
}));
vi.mock('../../identity/firebase-auth.js', () => ({ ensureFirebaseAdmin: () => false }));
// Capture interval jobs by name so a test can run one, as the hourly timer would.
const intervals = vi.hoisted(() => new Map<string, () => void | Promise<void>>());
vi.mock('../../../utils/interval-manager.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/interval-manager.js')>()),
  registerInterval: (name: string, callback: () => void | Promise<void>) => {
    intervals.set(name, callback);
    return () => intervals.delete(name);
  },
}));

const { persistGdprExport, loadGdprExport } = await import('../gdpr-export-store.js');
const { eraseUserRecord, findUserRecordRemnants } =
  await import('../../platform/erase-user-record.js');
const { ERASED_STORES } = await import('../../platform/user-stores.js');

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-17T12:00:00Z');
const BIG = { note: 'x'.repeat(800_000) }; // over the 750KB inline limit: stored in chunks
const paths = () => [...fs.docs.keys()].sort();
const ofExport = (id: string) => paths().filter((p) => p.startsWith(`gdpr_exports/${id}`));

async function store(id: string, uid: string, expiresInMs: number, data: unknown = { a: 1 }) {
  await persistGdprExport(id, uid, data, new Date(NOW - HOUR), new Date(NOW + expiresInMs));
}

beforeEach(() => fs.docs.clear());

describe('a stored export is erased with the account', () => {
  it('gdpr_exports is one of the stores account deletion empties', () => {
    expect(ERASED_STORES).toContainEqual({ collection: 'gdpr_exports', field: 'userId' });
  });

  it("deletes the user's exports and every chunk, and leaves another user's alone", async () => {
    await store('exp_alice_1', 'alice', HOUR, BIG);
    await store('exp_alice_2', 'alice', HOUR);
    await store('exp_bob_1', 'bob', HOUR, BIG);
    expect(ofExport('exp_alice_1').length).toBeGreaterThan(2); // the doc and its chunks

    const exportStores = ERASED_STORES.filter((s) => s.collection === 'gdpr_exports');
    await eraseUserRecord('alice', fs.db as never, exportStores, []);

    expect(paths().filter((p) => p.includes('alice'))).toEqual([]);
    expect(ofExport('exp_bob_1').length).toBeGreaterThan(2);
    expect(await findUserRecordRemnants(fs.db as never, 'alice', exportStores)).toEqual([]);
  });
});

describe('expired exports are swept from Firestore', () => {
  it('the hourly cleanup job deletes only the expired export, with its chunks', async () => {
    await store('exp_old', 'alice', -HOUR, BIG);
    await store('exp_new', 'alice', HOUR, BIG);
    const cleanup = intervals.get('gdpr-export-cleanup');
    if (!cleanup) throw new Error('gdpr-export-cleanup interval was not registered');

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    try {
      await cleanup();
      await vi.waitFor(() => expect(ofExport('exp_old')).toEqual([]));
      expect(ofExport('exp_new').length).toBeGreaterThan(2);

      await cleanup();
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      expect(ofExport('exp_new').length).toBeGreaterThan(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('expiry is stored as a Timestamp', () => {
  it('writes expiresAt as a Firestore Timestamp, and reads it back as the same instant', async () => {
    await store('exp_ts', 'alice', HOUR);
    const doc = fs.docs.get('gdpr_exports/exp_ts');
    expect(doc?.expiresAt).toBeInstanceOf(Timestamp);
    expect((doc?.expiresAt as Timestamp).toMillis()).toBe(NOW + HOUR);
    expect((await loadGdprExport('exp_ts'))?.expiresAt.getTime()).toBe(NOW + HOUR);
  });

  it('still reads an export written before, with expiresAt as an ISO string', async () => {
    await store('exp_old_shape', 'alice', HOUR);
    const doc = fs.docs.get('gdpr_exports/exp_old_shape') as Doc;
    doc.expiresAt = new Date(NOW + 2 * HOUR).toISOString();
    const loaded = await loadGdprExport('exp_old_shape');
    expect(loaded?.expiresAt.getTime()).toBe(NOW + 2 * HOUR);
    expect(loaded?.data).toEqual({ a: 1 });
  });
});

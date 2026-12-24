/**
 * The stores behind ONE_STORE_VECTORS and RECALL_EVERY_CALL on the Firestore emulator with the
 * real client: vectors come back byte for byte, calls in order, and nothing is written for
 * someone being erased. Synthetic only. Skips unless FIRESTORE_EMULATOR_HOST is set.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanForFirestore } from '../../../../utils/firestore-utils.js';
import type { IndexedCall } from '../../../ports/said-store.js';
import { firestoreFactVectorStore } from '../fact-vector-store.js';
import { firestoreSaidStore } from '../said-store.js';

vi.mock('firebase-admin/app', async () => vi.importActual('firebase-admin/app'));
vi.mock('firebase-admin/firestore', async () => vi.importActual('firebase-admin/firestore'));

const vector = (seed: number): Int8Array =>
  Int8Array.from({ length: 768 }, (_, i) => ((i * 7 + seed * 31) % 255) - 127);

describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('recall vector stores', () => {
  let db: Firestore;
  let uid = '';
  beforeAll(async () => {
    const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
    db = getAdminFirestore() as Firestore;
  });
  beforeEach(async () => {
    uid = `RecallEmu${Math.random().toString(36).slice(2)}`;
    await db.collection('bogle_users').doc(uid).set({ name: 'Test Person' });
  });
  const erasing = async () => db.collection('bogle_users').doc(uid).set({ erasing: true });

  it('keeps more fact vectors than one batch holds, and removes them', async () => {
    const store = firestoreFactVectorStore(db, cleanForFirestore);
    const all = Array.from({ length: 405 }, (_, i) => ({
      id: `v${i}`,
      model: 'm',
      vector: vector(i),
    }));
    await store.save(uid, all);
    const loaded = await store.load(uid);
    expect(loaded).toHaveLength(405);
    expect(loaded.find((v) => v.id === 'v404')).toEqual(all[404]);
    await store.remove(uid, ['v404']);
    expect((await store.load(uid)).some((v) => v.id === 'v404')).toBe(false);
  });

  const CALL: IndexedCall = {
    id: 'c1',
    at: '2026-01-02T10:00:00.000Z',
    model: 'm',
    topics: 2,
    places: [
      { turn: 't1', from: 0, to: 40 },
      { turn: 't2', from: 40, to: 90 },
    ],
    vectors: [vector(1), vector(2)],
  };

  it('keeps an indexed call, and one with nothing to index, until removed', async () => {
    const store = firestoreSaidStore(db, cleanForFirestore);
    const empty = { ...CALL, id: 'c0', at: '2026-01-01T10:00:00.000Z', places: [], vectors: [] };
    await store.save(uid, empty);
    await store.save(uid, CALL);
    expect(await store.indexed(uid, 100)).toEqual([CALL, empty]);
    await store.remove(uid, 'c0');
    expect(await store.indexed(uid, 100)).toEqual([CALL]);
  });

  it('reads indexed calls page by page, and only until there are enough passages', async () => {
    const store = firestoreSaidStore(db, cleanForFirestore);
    const at = (i: number) => new Date(Date.UTC(2026, 0, 1, i)).toISOString();
    const calls = Array.from({ length: 120 }, (_, i) => ({ ...CALL, id: `c${i}`, at: at(i) }));
    await Promise.all(calls.map(async (c) => store.save(uid, c)));
    const newestFirst = calls.map((c) => c.id).reverse();
    expect((await store.indexed(uid, 1000)).map((c) => c.id)).toEqual(newestFirst);
    // Two passages a call: the first page of 50 already has 100
    expect((await store.indexed(uid, 100)).map((c) => c.id)).toEqual(newestFirst.slice(0, 50));
  });

  it('reads calls newest first without hang-ups, and their turns in order', async () => {
    const conversations = db.collection('bogle_users').doc(uid).collection('conversations');
    const add = async (id: string, day: number, turnCount: number) =>
      conversations.doc(id).set({ startedAt: new Date(Date.UTC(2026, 0, day)), turnCount });
    await add('old', 1, 6);
    await add('hangup', 2, 2);
    await add('new', 3, 6);
    await add('now', 9, 6);
    const turns = conversations.doc('new').collection('turns');
    await turns.doc('b').set({ role: 'assistant', content: 'Hello', timestamp: new Date(2000) });
    await turns.doc('a').set({ role: 'user', content: 'Hi there', timestamp: new Date(1000) });
    await turns.doc('x').set({ role: 'system', content: 'note', timestamp: new Date(1500) });
    const store = firestoreSaidStore(db, cleanForFirestore);
    expect(await store.callIds(uid, new Date(Date.UTC(2026, 0, 9)))).toEqual(['new', 'old']);
    expect(await store.call(uid, 'new')).toEqual({
      id: 'new',
      at: '2026-01-03T00:00:00.000Z',
      turns: [
        { id: 'a', who: 'caller', text: 'Hi there' },
        { id: 'b', who: 'ferni', text: 'Hello' },
      ],
    });
    expect(await store.turn(uid, 'new', 'b')).toEqual({ id: 'b', who: 'ferni', text: 'Hello' });
    expect(await store.turn(uid, 'new', 'gone')).toBeUndefined();
    expect(await store.call(uid, 'gone')).toBeUndefined();
  });

  it('writes nothing for someone being erased', async () => {
    await erasing();
    await firestoreFactVectorStore(db, cleanForFirestore).save(uid, [
      { id: 'v', model: 'm', vector: vector(1) },
    ]);
    await firestoreSaidStore(db, cleanForFirestore).save(uid, CALL);
    expect(await firestoreFactVectorStore(db, cleanForFirestore).load(uid)).toEqual([]);
    expect(await firestoreSaidStore(db, cleanForFirestore).indexed(uid, 100)).toEqual([]);
  });
});

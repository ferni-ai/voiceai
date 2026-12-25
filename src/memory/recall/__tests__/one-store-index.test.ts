/** ONE_STORE_VECTORS: the whole store searchable by meaning, and its vectors kept up to date. */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FactVectorStore, StoredFactVector } from '../../ports/fact-vector-store.js';
import { createOneStoreIndex, oneStoreVectorsOn } from '../one-store-index.js';
import type { RecallFact } from '../session-recall.js';

const MODEL = 'test-model';
/** Facts embedded per call start. */
const MAX_FRESH = 300;
/** The stored id of a sentence: changing it would orphan every vector already saved. */
const sentenceId = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 32);
const facts = (n: number): RecallFact[] =>
  Array.from({ length: n }, (_, i) => ({
    entity: 'User',
    key: 'hobby',
    value: `hobby ${i}`,
    confidence: 0.9,
  }));
const sentence = (i: number): string => `My hobby: hobby ${i}.`;
const vectorOf = (i: number, model = MODEL): StoredFactVector => ({
  id: sentenceId(sentence(i)),
  model,
  vector: Int8Array.from([i + 1, 1]),
});

function memoryStore(start: StoredFactVector[], load?: FactVectorStore['load']) {
  const docs = new Map(start.map((v) => [v.id, v]));
  const store: FactVectorStore = {
    load: load ?? (async () => [...docs.values()]),
    save: async (_u, all) => all.forEach((v) => docs.set(v.id, v)),
    remove: async (_u, ids) => ids.forEach((id) => docs.delete(id)),
  };
  return { docs, store };
}

async function callStart(vectors: FactVectorStore, all: RecallFact[], fresh = [1, 0]) {
  const base = { facts: async () => [], summaries: async () => [], canonicalFacts: async () => [] };
  const index = createOneStoreIndex(base, vectors, 'user-1', Promise.resolve(MODEL));
  await index.store.canonicalFacts?.('user-1');
  const items = index.items(all);
  const made = new Map(items.filter((i) => !i.vector).map((i) => [i.id, fresh]));
  await index.keep(made);
  return { items, made };
}

beforeEach(() => vi.stubEnv('ONE_STORE_WHOLE_RECALL', 'on'));
afterEach(() => vi.unstubAllEnvs());

describe('the one store index', () => {
  it('needs MEMORY_ONE_STORE=on as well as its own flag', () => {
    expect(oneStoreVectorsOn({ ONE_STORE_VECTORS: 'on', MEMORY_ONE_STORE: 'shadow' })).toBe(false);
    expect(oneStoreVectorsOn({ MEMORY_ONE_STORE: 'on' })).toBe(false);
    expect(oneStoreVectorsOn({ ONE_STORE_VECTORS: 'on', MEMORY_ONE_STORE: 'on' })).toBe(true);
  });

  it('holds every fact with a stored vector, however old, and embeds only the rest', async () => {
    const all = facts(MAX_FRESH + 200);
    const { docs, store } = memoryStore(all.slice(1).map((_, i) => vectorOf(i + 1)));
    const { items, made } = await callStart(store, all);
    expect(items).toHaveLength(all.length);
    expect([...made.keys()]).toHaveLength(1);
    expect(docs.has(sentenceId(sentence(0)))).toBe(true);
  });

  it('fills an empty store over a few calls', async () => {
    const { docs, store } = memoryStore([]);
    const all = facts(MAX_FRESH + 50);
    expect((await callStart(store, all)).items).toHaveLength(MAX_FRESH);
    expect((await callStart(store, all)).items).toHaveLength(all.length);
    expect(docs.size).toBe(all.length);
  });

  it('saves a vector as bytes that point the same way', async () => {
    const saved = async (fresh: number[]) => {
      const { docs, store } = memoryStore([]);
      await callStart(store, facts(1), fresh);
      return [...(docs.get(sentenceId(sentence(0)))?.vector ?? [])];
    };
    expect(await saved([0.5, -0.25, 0])).toEqual([127, -63, 0]);
    expect(await saved([0, 0])).toEqual([0, 0]);
  });

  it('makes a vector again when it is from another model', async () => {
    const { docs, store } = memoryStore([vectorOf(0, 'older-model')]);
    const { made } = await callStart(store, facts(1));
    expect(made.size).toBe(1);
    expect(docs.get(sentenceId(sentence(0)))?.model).toBe(MODEL);
  });

  it('deletes the vector of a fact that is gone: changed, retired or forgotten', async () => {
    const { docs, store } = memoryStore([vectorOf(0), vectorOf(7)]);
    await callStart(store, facts(1));
    expect([...docs.keys()]).toEqual([sentenceId(sentence(0))]);
  });

  it('deletes nothing when no fact was loaded, or when only the newest were', async () => {
    const { docs, store } = memoryStore([vectorOf(0), vectorOf(7)]);
    await callStart(store, []);
    expect(docs.size).toBe(2);
    vi.stubEnv('ONE_STORE_WHOLE_RECALL', 'off');
    await callStart(store, facts(1));
    expect(docs.size).toBe(2);
  });

  it('vectors that cannot be read: the newest facts are embedded, nothing is written', async () => {
    const { docs, store } = memoryStore([vectorOf(7)], async () => Promise.reject(new Error('x')));
    const { items } = await callStart(store, facts(3));
    expect(items.map((i) => i.vector)).toEqual([undefined, undefined, undefined]);
    expect(docs.size).toBe(1);
  });
});

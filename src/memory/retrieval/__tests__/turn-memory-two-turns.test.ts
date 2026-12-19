/**
 * #4845: per-turn memory recall reused one search for every turn of a call. The vector store
 * cached embedding-only searches under one constant key, so each later turn got the first
 * turn's results: the same TURN_MEMORY topScore on every turn, and a turn that named a
 * remembered fact retrieved nothing. #5038 keyed that cache by the query vector.
 *
 * Two caller turns run through the real retrieveForTurn, hybridSearch, searchMemories, embed(),
 * FirestoreVectorStore and its search cache. Only the embedding model, Firestore's findNearest
 * and the keyword legs are fakes. Fictional caller and facts.
 *
 * The modules under test are imported fresh for each test (vi.resetModules, then import()), so
 * the mocks below apply even when another test file already loaded the real modules in the same
 * module space (vitest --no-isolate), and the module-level state (the search cache, the
 * embedding provider, the surfacing history) starts empty. afterAll drops the mocked instances
 * so the next file in that space does not get them.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmbeddingProvider } from '../../embeddings.js';
import type { FirestoreVectorStore } from '../../firestore-vector-store/core.js';
import type { TurnMemoryLogFields, TurnMemoryLogInput } from '../turn-memory-log.js';

const fake = vi.hoisted(() => ({
  store: null as unknown,
  queryVectors: [] as number[][],
  lines: [] as TurnMemoryLogFields[],
}));

vi.mock('../../firestore-vector-store/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../firestore-vector-store/index.js')>()),
  getFirestoreVectorStore: () => fake.store,
}));
vi.mock('../../firestore-vector-store/forget-filter.js', () => ({
  withoutForgotten: async (_userId: string, results: unknown[]) => results,
}));
vi.mock('../../rust-accelerator.js', () => ({
  // Cosine top-k, best first, >= minScore: the native module's contract.
  topKSimilar: (query: number[], candidates: number[][], k: number, minScore = 0) => {
    const norm = (v: number[]) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    const cosine = (c: number[]) =>
      query.reduce((s, x, i) => s + x * (c[i] ?? 0), 0) / (norm(query) * norm(c));
    const scored = candidates
      .map((c, idx) => ({ idx, score: cosine(c) }))
      .filter((s) => s.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
    return { indices: scored.map((s) => s.idx), similarities: scored.map((s) => s.score) };
  },
}));
vi.mock('../bm25-search.js', () => ({ searchEntitiesBM25: async () => [] }));
vi.mock('../../entity-store/storage.js', () => ({
  findEntityByAlias: async () => null,
  searchEntities: async () => [],
}));
vi.mock('../cross-encoder.js', () => ({
  rerankHybridResults: async (_q: string, results: unknown[]) => results,
}));
// The real TURN_MEMORY fields (topScore included), captured instead of logged.
vi.mock('../turn-memory-log.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../turn-memory-log.js')>();
  return {
    ...real,
    logTurnMemory: (input: TurnMemoryLogInput) => {
      fake.lines.push(real.turnMemoryLogFields(input));
    },
  };
});

/** The modules under test, imported fresh for each test after vi.resetModules(). */
async function loadModules() {
  const [core, cache, embeddings, retrieval] = await Promise.all([
    import('../../firestore-vector-store/core.js'),
    import('../../firestore-vector-store/search-cache.js'),
    import('../../embeddings.js'),
    import('../turn-memory-retrieval.js'),
  ]);
  return {
    FirestoreVectorStore: core.FirestoreVectorStore,
    resetVectorSearchCache: cache.resetVectorSearchCache,
    setEmbeddingProvider: embeddings.setEmbeddingProvider,
    clearSessionSurfacingHistory: retrieval.clearSessionSurfacingHistory,
    retrieveForTurn: retrieval.retrieveForTurn,
  };
}

const CALLER = 'caller-4845';
const SESSION = 'call-4845';
const SMALL_TALK = 'Morning! Long week at work, honestly.';
const ASKS_FACT = 'Remind me which city my sister moved to?';
// Unit vectors. Small talk sits near neither fact (cosine 0.48 and 0.36, under the 0.55 floor);
// the question sits on the sister fact (0.8). The two turns are 0.768 apart: no fuzzy cache hit.
const VECTORS = new Map<string, number[]>([
  [SMALL_TALK, [0.48, 0.8, 0.36]],
  [ASKS_FACT, [0, 0.6, 0.8]],
]);
const FACTS = [
  { id: 'fact-bikes', text: 'They restore old bicycles on weekends', embedding: [1, 0, 0] },
  { id: 'fact-sister-city', text: 'Their sister Ines moved to Duluth', embedding: [0, 0, 1] },
].map((f) => ({ ...f, metadata: { userId: CALLER, source: 'dynamic_facts' } }));

const FIXTURE_DIMENSIONS = 3;
const FIXTURE_MODEL = 'fixture-3d';

/** The embedding model: a fixed vector per fixture text, and every text it was asked for. */
class FixtureEmbeddings implements EmbeddingProvider {
  readonly seen: string[] = [];
  get dimensions(): number {
    return FIXTURE_DIMENSIONS;
  }
  get model(): string {
    return FIXTURE_MODEL;
  }
  async embed(text: string): Promise<number[]> {
    this.seen.push(text);
    const vector = VECTORS.get(text);
    if (!vector) throw new Error('no fixture vector');
    return vector;
  }
  async embedBatch(texts: string[]): Promise<number[][]> {
    return Promise.all(texts.map(async (t) => this.embed(t)));
  }
}

/** The real store over a fake Firestore whose findNearest records each query vector. */
function storeOverFacts(Store: typeof FirestoreVectorStore): FirestoreVectorStore {
  const store = new Store({ embeddingDimension: 3 });
  const collection = {
    where: function () {
      return this;
    },
    findNearest: ({ queryVector }: { queryVector: number[] }) => ({
      get: async () => {
        fake.queryVectors.push(queryVector);
        return { docs: FACTS.map((f) => ({ id: f.id, data: () => f })) };
      },
    }),
  };
  const db = { collection: () => collection };
  Object.assign(store, { db, _initialized: true, useFallback: false });
  return store;
}

describe('per-turn memory recall searches with each turn (#4845)', () => {
  let mod: Awaited<ReturnType<typeof loadModules>>;
  let model: FixtureEmbeddings;
  const turn = (transcript: string, turnNumber: number) =>
    mod.retrieveForTurn({ userId: CALLER, sessionId: SESSION, transcript, turnNumber });

  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv('TURN_MEMORY_RRF_SCALE', 'on');
    mod = await loadModules();
    mod.resetVectorSearchCache();
    model = new FixtureEmbeddings();
    mod.setEmbeddingProvider(model);
    fake.store = storeOverFacts(mod.FirestoreVectorStore);
    fake.queryVectors = [];
    fake.lines = [];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    mod.setEmbeddingProvider(null);
    mod.resetVectorSearchCache();
    mod.clearSessionSurfacingHistory(SESSION);
  });

  afterAll(() => {
    fake.store = null;
    vi.resetModules();
  });

  it('a later turn searches with its own words and retrieves the fact it names', async () => {
    const first = await turn(SMALL_TALK, 2);
    const second = await turn(ASKS_FACT, 3);

    expect(model.seen).toEqual([SMALL_TALK, ASKS_FACT]);
    expect(fake.queryVectors).toEqual([VECTORS.get(SMALL_TALK), VECTORS.get(ASKS_FACT)]);
    expect(first.memories.map((m) => m.id)).toEqual([]);
    expect(second.memories.map((m) => m.id)).toEqual(['fact-sister-city']);
    expect(fake.lines.map((l) => [l.turn, l.injected, l.topScore])).toEqual([
      [2, 0, 0.48],
      [3, 1, 0.8],
    ]);
  });
});

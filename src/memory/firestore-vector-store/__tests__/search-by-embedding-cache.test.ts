/**
 * Regression test for #4845: `searchByEmbedding` used a constant `'[embedding]'`
 * cache key, so `VectorSearchCache.get` hit an exact match on Turn 1's cached
 * results for every subsequent turn of the call (producing a flat `topScore`
 * and dropping Turn 2's actual memory matches).
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as unknown[][]);
vi.mock('../../../utils/safe-logger.js', () => ({
  getLogger: () => ({
    debug: (...a: unknown[]) => logCalls.push(a),
    info: (...a: unknown[]) => logCalls.push(a),
    warn: (...a: unknown[]) => logCalls.push(a),
    error: (...a: unknown[]) => logCalls.push(a),
  }),
  createLogger: () => ({
    debug: (...a: unknown[]) => logCalls.push(a),
    info: (...a: unknown[]) => logCalls.push(a),
    warn: (...a: unknown[]) => logCalls.push(a),
    error: (...a: unknown[]) => logCalls.push(a),
  }),
}));

vi.mock('../../rust-accelerator.js', () => ({
  topKSimilar: (query: number[], candidates: number[][], k: number, minScore = 0) => {
    const scored = candidates
      .map((c, idx) => {
        const dot = query.reduce((acc, v, i) => acc + v * (c[i] ?? 0), 0);
        const qNorm = Math.sqrt(query.reduce((acc, v) => acc + v * v, 0));
        const cNorm = Math.sqrt(c.reduce((acc, v) => acc + v * v, 0));
        const score = qNorm && cNorm ? dot / (qNorm * cNorm) : 0;
        return { idx, score };
      })
      .filter((s) => s.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
    return {
      indices: scored.map((s) => s.idx),
      similarities: scored.map((s) => s.score),
    };
  },
}));

vi.mock('../forget-filter.js', () => ({
  withoutForgotten: async (_userId: string, results: unknown[]) => results,
}));

import { FirestoreVectorStore } from '../core.js';
import { embeddingCacheKey, resetVectorSearchCache } from '../search-cache.js';

const USER_ID = 'sam-rivera-4845';
const DOCS = [
  {
    id: 'fact-greeting',
    text: 'Sam Rivera prefers quiet mornings with Biscuit',
    embedding: [0.56, 0.828, 0],
    metadata: { userId: USER_ID, source: 'dynamic_facts' },
  },
  {
    id: 'fact-mom-home',
    text: 'Mia lives in Portland near the river',
    embedding: [0, 0, 1],
    metadata: { userId: USER_ID, source: 'dynamic_facts' },
  },
];

function createStore(onFindNearest: () => void): FirestoreVectorStore {
  const store = new FirestoreVectorStore({ embeddingDimension: 3 });
  const db = {
    collection: () => ({
      where: function () {
        return this;
      },
      findNearest: () => ({
        get: async () => {
          onFindNearest();
          return { docs: DOCS.map((d) => ({ id: d.id, data: () => d })) };
        },
      }),
    }),
  };
  Object.assign(store, { db, _initialized: true, useFallback: false });
  return store;
}

describe('searchByEmbedding cache isolation (#4845)', () => {
  beforeEach(() => {
    resetVectorSearchCache();
    logCalls.length = 0;
  });

  it('produces distinct cache keys for distinct embeddings and never leaks PII in logs', async () => {
    const turn1 = [1, 0, 0]; // greeting vector -> matches fact-greeting (~0.56)
    const turn2 = [0, 0, 1]; // "Where does Mia live?" -> matches fact-mom-home (1.0)
    expect(embeddingCacheKey(turn1)).not.toBe(embeddingCacheKey(turn2));

    let firestoreCalls = 0;
    const store = createStore(() => {
      firestoreCalls += 1;
    });

    const r1 = await store.searchByEmbedding(turn1, {
      filter: { userId: USER_ID },
      topK: 5,
      minScore: 0.3,
    });
    const r2 = await store.searchByEmbedding(turn2, {
      filter: { userId: USER_ID },
      topK: 5,
      minScore: 0.3,
    });

    expect(firestoreCalls).toBe(2);
    expect(r1[0]?.document.id).toBe('fact-greeting');
    expect(r2[0]?.document.id).toBe('fact-mom-home');
    expect(r2[0]!.score).toBeGreaterThan(r1[0]!.score);

    // Log privacy: no caller names, facts, or quotes in any log call.
    const serialized = JSON.stringify(logCalls);
    expect(serialized).not.toContain('Sam Rivera');
    expect(serialized).not.toContain('Portland');
    expect(serialized).not.toContain('Mia');
    expect(serialized).not.toContain('Biscuit');
  });

  it('still hits cache for identical and near-identical (>=0.95 cosine) embeddings', async () => {
    let firestoreCalls = 0;
    const store = createStore(() => {
      firestoreCalls += 1;
    });

    const v1 = [0, 0, 1];
    const vNear = [0.05, 0, 0.9987]; // cosine ~ 0.9987 >= 0.95
    const r1 = await store.searchByEmbedding(v1, {
      filter: { userId: USER_ID },
      topK: 5,
      minScore: 0.3,
    });
    const rExact = await store.searchByEmbedding(v1, {
      filter: { userId: USER_ID },
      topK: 5,
      minScore: 0.3,
    });
    const rFuzzy = await store.searchByEmbedding(vNear, {
      filter: { userId: USER_ID },
      topK: 5,
      minScore: 0.3,
    });

    expect(firestoreCalls).toBe(1);
    expect(rExact[0]?.document.id).toBe(r1[0]?.document.id);
    expect(rFuzzy[0]?.document.id).toBe(r1[0]?.document.id);
  });
});

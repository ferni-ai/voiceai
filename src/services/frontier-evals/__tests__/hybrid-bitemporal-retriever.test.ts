import { describe, expect, it } from 'vitest';
import { evaluateHybridRetrieval } from '../hybrid-bitemporal-eval.js';
import {
  searchBiTemporalHybridMemory,
  type BiTemporalMemoryRecord,
} from '../hybrid-bitemporal-retriever.js';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const DAY = 86_400_000;

const CORPUS: readonly BiTemporalMemoryRecord[] = [
  {
    id: 'mem-old-city',
    text: 'User lives in Austin Texas near downtown',
    embedding: [0.9, 0.1, 0.0],
    validFromMs: NOW - 180 * DAY,
    validToMs: NOW - 30 * DAY,
    supersededBy: 'mem-new-city',
    recordedAtMs: NOW - 180 * DAY,
    tags: ['location'],
  },
  {
    id: 'mem-new-city',
    text: 'User relocated to Seattle Washington for a new engineering role',
    embedding: [0.95, 0.05, 0.0],
    validFromMs: NOW - 30 * DAY,
    validToMs: null,
    supersededBy: null,
    recordedAtMs: NOW - 2 * DAY,
    tags: ['location', 'career'],
  },
  {
    id: 'mem-future-trip',
    text: 'User plans a Japan ski trip next winter',
    embedding: [0.2, 0.9, 0.0],
    validFromMs: NOW + 10 * DAY,
    validToMs: null,
    supersededBy: null,
    recordedAtMs: NOW - DAY,
    tags: ['travel'],
  },
  {
    id: 'mem-coffee',
    text: 'User prefers oat milk cortado in the morning before standup',
    embedding: [0.0, 0.1, 0.99],
    validFromMs: NOW - 15 * DAY,
    validToMs: null,
    supersededBy: null,
    recordedAtMs: NOW - 5 * DAY,
    tags: ['preference'],
  },
];

describe('hybrid-bitemporal-retriever', () => {
  it('excludes expired, superseded, and not-yet-valid records while fusing dense and BM25 scores', () => {
    const result = searchBiTemporalHybridMemory(CORPUS, {
      text: 'where does the user live Seattle relocation',
      embedding: [0.94, 0.06, 0.0],
      asOfMs: NOW,
      topK: 3,
    });

    expect(result.filteredExpiredOrSuperseded).toBe(2);
    expect(result.hits[0]?.id).toBe('mem-new-city');
    expect(result.hits.some((h) => h.id === 'mem-old-city')).toBe(false);
    expect(result.hits.some((h) => h.id === 'mem-future-trip')).toBe(false);
    expect(result.hits[0]?.bm25Rank).toBe(1);
    expect(result.hits[0]?.denseRank).toBe(1);
  });

  it('computes Recall@K, Precision@K, MRR, and NDCG@K evaluation metrics deterministically', () => {
    const summary = evaluateHybridRetrieval(
      CORPUS,
      [
        {
          query: {
            text: 'Seattle engineering relocation',
            embedding: [0.95, 0.05, 0.0],
            asOfMs: NOW,
          },
          relevantIds: ['mem-new-city'],
        },
        {
          query: {
            text: 'morning oat milk cortado preference',
            embedding: [0.0, 0.1, 0.99],
            asOfMs: NOW,
          },
          relevantIds: ['mem-coffee'],
        },
      ],
      { k: 2, minRecallAtK: 0.9, minMrr: 0.9 }
    );

    expect(summary.caseCount).toBe(2);
    expect(summary.meanRecallAtK).toBe(1);
    expect(summary.mrr).toBe(1);
    expect(summary.meanNdcgAtK).toBe(1);
    expect(summary.passedGate).toBe(true);
  });
});

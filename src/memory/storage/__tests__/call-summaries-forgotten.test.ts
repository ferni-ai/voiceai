/**
 * IM-01: readCallSummaries preserves `forgottenAt` in LIVE_FIELDS projection,
 * excludes forgotten summaries by default, and allows user-memory-indexer to
 * opt in with `includeForgotten: true` so stale vectors are purged.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const indexed: Array<{ id: string; text: string }> = [];
const removed: string[] = [];

vi.mock('../../semantic-rag.js', () => ({
  indexConversationSummary: async (_u: string, s: { id: string; text: string }) => {
    indexed.push({ id: s.id, text: s.text });
  },
}));
vi.mock('../../retrieval/conversation-index.js', () => ({
  removeConversationDocument: async (id: string) => {
    removed.push(id);
  },
}));

interface CapturedQuery {
  collection: string;
  select?: string[];
  orderBy?: [string, string];
  limit?: number;
}

/**
 * Firestore stand-in that faithfully enforces `.select(...)` field projection,
 * stripping any field not listed in the select clause (matching real Firestore).
 */
function projectingDb(
  byCollection: Record<string, Array<{ id: string; data: Record<string, unknown> }>>
) {
  const queries: CapturedQuery[] = [];
  const db = {
    collection: () => ({
      doc: () => ({
        collection: (name: string) => {
          const q: CapturedQuery = { collection: name };
          const chain = {
            select: (...fields: string[]) => ((q.select = fields), chain),
            orderBy: (field: string, dir: string) => ((q.orderBy = [field, dir]), chain),
            limit: (n: number) => ((q.limit = n), chain),
            where: () => chain,
            get: async () => {
              queries.push(q);
              const rows = byCollection[name] ?? [];
              const docs = rows.map(({ id, data }) => ({
                id,
                data: () => {
                  if (!q.select) return { ...data };
                  const projected: Record<string, unknown> = {};
                  for (const field of q.select) {
                    if (field in data) projected[field] = data[field];
                  }
                  return projected;
                },
              }));
              return { docs, empty: docs.length === 0 };
            },
          };
          return chain;
        },
      }),
    }),
  };
  return { db: db as unknown as Firestore, queries };
}

import { readCallSummaries } from '../call-summaries.js';

describe('readCallSummaries forgottenAt projection & filtering (IM-01)', () => {
  const keptLive = {
    id: 'sum_kept',
    data: {
      timestamp: '2026-01-10T12:00:00.000Z',
      mainTopics: ['gardening'],
      keyPoints: ['Planted tomatoes in the backyard'],
      emotionalArc: 'calm',
    },
  };
  const forgottenLive = {
    id: 'sum_forgotten',
    data: {
      timestamp: '2026-01-11T12:00:00.000Z',
      mainTopics: ['weekend'],
      keyPoints: ['Talked about weekend plans without naming any topic'],
      emotionalArc: 'neutral',
      forgottenAt: '2026-01-12T00:00:00.000Z',
    },
  };

  it('includes forgottenAt in LIVE_FIELDS and excludes forgotten live summaries by default', async () => {
    const { db, queries } = projectingDb({ summaries: [keptLive, forgottenLive] });
    const res = await readCallSummaries(db, 'u1', { limit: 10 }, { LIVE_SUMMARIES: 'on' });

    expect(queries[0]?.select).toContain('forgottenAt');
    expect(res.docs.map((d) => d.id)).toEqual(['sum_kept']);
    expect(res.docs[0]?.data().forgottenAt).toBeUndefined();
  });

  it('does not fall back to legacy summaries when all live summaries are forgotten', async () => {
    const { db, queries } = projectingDb({
      summaries: [forgottenLive],
      conversation_summaries: [
        { id: 'legacy_1', data: { summary: 'Old legacy summary', timestamp: '2025-01-01' } },
      ],
    });
    const res = await readCallSummaries(db, 'u1', { limit: 10 }, { LIVE_SUMMARIES: 'on' });

    expect(queries.map((q) => q.collection)).toEqual(['summaries']);
    expect(res.docs).toEqual([]);
  });

  it('excludes forgotten legacy conversation_summaries by default when LIVE_SUMMARIES is off', async () => {
    const { db } = projectingDb({
      conversation_summaries: [
        { id: 'leg_kept', data: { summary: 'Kept legacy summary', timestamp: '2025-05-01' } },
        {
          id: 'leg_forgotten',
          data: {
            summary: 'Forgotten legacy summary',
            timestamp: '2025-05-02',
            forgottenAt: '2025-05-03T00:00:00.000Z',
          },
        },
      ],
    });
    const res = await readCallSummaries(db, 'u1', { limit: 10 }, {});
    expect(res.docs.map((d) => d.id)).toEqual(['leg_kept']);
  });

  it('preserves forgottenAt on returned docs when includeForgotten: true is explicitly requested', async () => {
    const { db } = projectingDb({ summaries: [keptLive, forgottenLive] });
    const res = await readCallSummaries(
      db,
      'u1',
      { limit: 10, includeForgotten: true },
      { LIVE_SUMMARIES: 'on' }
    );

    expect(res.docs.map((d) => d.id)).toEqual(['sum_kept', 'sum_forgotten']);
    expect(res.docs[1]?.data().forgottenAt).toBe('2026-01-12T00:00:00.000Z');
  });
});

describe('user-memory-indexer drops live summaries marked forgottenAt (IM-01)', () => {
  beforeEach(() => {
    indexed.length = 0;
    removed.length = 0;
    vi.unstubAllEnvs();
  });

  it('purges vector copies for live summaries with forgottenAt even when text matches no topic', async () => {
    vi.stubEnv('LIVE_SUMMARIES', 'on');
    const { db } = projectingDb({
      summaries: [
        {
          id: 'live_ok',
          data: {
            timestamp: '2026-01-10T12:00:00.000Z',
            mainTopics: ['baking'],
            keyPoints: ['Baked sourdough bread on Sunday morning'],
            emotionalArc: 'happy',
          },
        },
        {
          id: 'live_forgotten_text',
          data: {
            timestamp: '2026-01-11T12:00:00.000Z',
            mainTopics: ['errands'],
            keyPoints: ['Picked up groceries and walked the dog'],
            emotionalArc: 'neutral',
            forgottenAt: '2026-01-12T00:00:00.000Z',
          },
        },
        {
          id: 'live_forgotten_short',
          data: {
            timestamp: '2026-01-12T12:00:00.000Z',
            mainTopics: [],
            keyPoints: ['short'],
            forgottenAt: '2026-01-13T00:00:00.000Z',
          },
        },
      ],
      dynamic_facts: [],
      insights: [],
    });

    vi.resetModules();
    vi.doMock('../../firestore-factory.js', () => ({ getFirestore: () => db }));
    vi.doMock('../../../utils/firestore-utils.js', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../../../utils/firestore-utils.js')>()),
      getFirestoreDb: () => ({
        collection: () => ({
          doc: () => ({
            collection: () => ({
              doc: () => ({
                get: async () => ({ exists: true, data: () => ({ topics: ['unrelated'] }) }),
              }),
            }),
          }),
        }),
      }),
    }));

    const { indexUserMemories } = await import('../../signals/user-memory-indexer.js');
    const result = await indexUserMemories('u1', {} as never);

    expect(indexed.map((d) => d.id)).toEqual(['live_ok']);
    expect(removed.sort()).toEqual(['live_forgotten_short', 'live_forgotten_text']);
    expect(result.categories['forgotten']).toBe(2);
  });
});

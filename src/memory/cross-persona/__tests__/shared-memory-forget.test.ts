/**
 * Regression tests for #3995: shared-memory-api and knowledge-graph insight-store
 * must suppress forgotten topics when FORGET_EVERY_READER=on, fail closed when
 * forgotten topics are unreadable, and leave behavior unchanged when off.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  topics: [] as string[] | null,
  kgDocs: [] as Array<Record<string, unknown>>,
}));

vi.mock('../../firestore-factory.js', () => ({
  getFirestore: () => null,
}));

vi.mock('../../recall/forget-every-reader.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../../recall/forget-every-reader.js')>();
  return {
    ...orig,
    forgottenPassageCheck: async () => {
      if (!orig.forgetEveryReaderEnabled()) return null;
      if (state.topics === null) return () => true; // fail closed
      const topics = state.topics;
      return (text: string) => orig.aboutForgotten(text, topics);
    },
  };
});

vi.mock('@google-cloud/firestore', () => ({
  Firestore: class {
    collection() {
      return {
        doc: () => ({
          collection: () => ({
            doc: (id: string) => ({
              get: async () => {
                const hit = state.kgDocs.find((d) => d.id === id);
                return { exists: Boolean(hit), data: () => hit };
              },
            }),
            orderBy: () => ({
              get: async () => ({
                docs: state.kgDocs.map((d) => ({ data: () => d })),
              }),
              limit: () => ({
                get: async () => ({
                  docs: state.kgDocs.map((d) => ({ data: () => d })),
                }),
              }),
            }),
          }),
        }),
      };
    }
  },
}));

import {
  createInsight,
  getInsightsForPersona,
  getMemories,
  storeMemory,
} from '../shared-memory-api.js';
import { getAllInsights, getInsight } from '../../knowledge-graph/storage/insight-store.js';

let seq = 0;
const nextUser = () => `sam-rivera-shared-${++seq}`;

describe('shared memory & KG insight forget isolation (#3995)', () => {
  beforeEach(() => {
    state.topics = [];
    state.kgDocs = [];
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('filters forgotten topics from shared memories and cross-persona insights when flag is on', async () => {
    const uid = nextUser();
    await storeMemory({
      userId: uid,
      content: 'Sam Rivera interviewed at Northwind Labs last Tuesday',
      category: 'fact',
      capturedBy: 'ferni',
      emotionalWeight: 0.7,
      confidence: 0.9,
      relevantToPersonas: ['ferni', 'peter'],
    });
    await storeMemory({
      userId: uid,
      content: 'Biscuit loves chasing tennis balls at the park',
      category: 'fact',
      capturedBy: 'ferni',
      emotionalWeight: 0.8,
      confidence: 0.95,
      relevantToPersonas: ['ferni', 'maya'],
    });
    await createInsight({
      userId: uid,
      fromPersona: 'peter',
      forPersonas: ['ferni'],
      content: 'Follow up about the Northwind Labs offer',
      priority: 9,
      confidence: 0.9,
      relatedMemoryIds: [],
    });
    await createInsight({
      userId: uid,
      fromPersona: 'maya',
      forPersonas: ['ferni'],
      content: 'Celebrate the morning walk streak with Biscuit',
      priority: 7,
      confidence: 0.85,
      relatedMemoryIds: [],
    });

    state.topics = ['northwind'];

    // Flag off: all items returned
    const offMem = await getMemories(uid);
    const offIns = await getInsightsForPersona(uid, 'ferni');
    expect(offMem.memories).toHaveLength(2);
    expect(offIns).toHaveLength(2);

    // Flag on: Northwind items excluded
    vi.stubEnv('FORGET_EVERY_READER', 'on');
    const onMem = await getMemories(uid);
    const onIns = await getInsightsForPersona(uid, 'ferni');
    expect(onMem.memories.map((m) => m.content)).toEqual([
      'Biscuit loves chasing tennis balls at the park',
    ]);
    expect(onIns.map((i) => i.content)).toEqual(['Celebrate the morning walk streak with Biscuit']);

    // Fail closed when forgotten topics unreadable
    state.topics = null;
    expect((await getMemories(uid)).memories).toEqual([]);
    expect(await getInsightsForPersona(uid, 'ferni')).toEqual([]);
  });

  it('filters forgotten topics from knowledge-graph insight-store reads when flag is on', async () => {
    const uid = nextUser();
    state.kgDocs = [
      {
        id: 'kg-1',
        insightType: 'pattern',
        title: 'Northwind stress pattern',
        description: 'Sam Rivera feels drained after Northwind meetings',
        confidence: 0.85,
        salience: 0.9,
        entityIds: ['e1'],
        evidence: ['Northwind standup'],
        surfacedCount: 0,
      },
      {
        id: 'kg-2',
        insightType: 'growth',
        title: 'Consistent walks with Biscuit',
        description: 'Morning walks with Biscuit improve mood',
        confidence: 0.9,
        salience: 0.8,
        entityIds: ['e2'],
        evidence: ['park walk'],
        surfacedCount: 0,
      },
    ];
    state.topics = ['northwind'];

    // Flag off
    expect(await getAllInsights(uid)).toHaveLength(2);
    expect(await getInsight(uid, 'kg-1')).not.toBeNull();

    // Flag on
    vi.stubEnv('FORGET_EVERY_READER', 'on');
    const kept = await getAllInsights(uid);
    expect(kept.map((i) => i.id)).toEqual(['kg-2']);
    expect(await getInsight(uid, 'kg-1')).toBeNull();
    expect(await getInsight(uid, 'kg-2')).not.toBeNull();

    // Fail closed
    state.topics = null;
    expect(await getAllInsights(uid)).toEqual([]);
    expect(await getInsight(uid, 'kg-2')).toBeNull();
  });
});

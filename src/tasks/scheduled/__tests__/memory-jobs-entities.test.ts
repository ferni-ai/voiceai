/**
 * The nightly memory jobs read a caller's dynamic_entities (getUserMemories in memory-jobs.ts).
 * They ordered by `importance`, which no writer sets, so Firestore returned nothing. Seen here
 * through MemoryDecayJob (the memories it hands the decay manager) and MemoryDeduplicationJob (the
 * memories it hands the LSH scan). Only Firestore, the memory services and the hold check are fakes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemoryItem } from '../../../memory/index.js';
import type { FakeRows } from '../../../memory/dynamic/__tests__/entity-store-fake.js';

const h = vi.hoisted(() => {
  const rows: Record<string, unknown> = {};
  return { rows, decayed: [] as unknown[], held: new Set<string>() };
});

vi.mock('../../../utils/firebase-admin-app.js', async () => {
  const { fakeFirestore } = await import('../../../memory/dynamic/__tests__/entity-store-fake.js');
  return { getAdminFirestore: () => fakeFirestore(h.rows as FakeRows) };
});
vi.mock('../skip-if-held.js', () => ({ skipIfHeld: async (uid: string) => h.held.has(uid) }));
vi.mock('../../../memory/index.js', async () => ({
  ...(await vi.importActual<object>('../../../memory/dynamic/entity-docs.js')), // the real entity reader
  checkMemoryHealthAlerts: vi.fn().mockResolvedValue([]),
  collectMemoryMetrics: vi.fn(),
  getFirestoreStore: () => ({ getProfile: async () => null }),
  getMemoryConsolidator: vi.fn(),
  getMemoryDecayManager: () => ({
    updateDecay: (memories: unknown[]) => {
      h.decayed.push(...memories);
      return memories;
    },
    pruneWeakMemories: () => ({ archived: [], active: [] }),
  }),
  getMemoryDeduplicator: vi.fn(),
}));
vi.mock('../../../memory/lsh-deduplication.js', () => ({ findDuplicatesLSH: vi.fn(() => []) }));
vi.mock('../../../memory/rust-accelerator.js', () => ({
  findDuplicatesLsh: vi.fn(() => []),
  isRustAvailable: vi.fn(() => false),
  getRustInfo: vi.fn(() => ({ threads: 1 })),
}));

const { MemoryDecayJob, MemoryDeduplicationJob } = await import('../memory-jobs.js');
const { findDuplicatesLSH } = await import('../../../memory/lsh-deduplication.js');

const ENTITIES = 'bogle_users/u1/dynamic_entities';
/** As the extraction writer stores them: name, type, extractedAt; no importance. */
const entity = (id: string, name: string, type: string, day: number) => ({
  id,
  data: {
    name,
    type,
    attributes: {},
    confidence: 0.9,
    extractedAt: `2026-12-0${day}T10:00:00.000Z`,
  },
});

async function decayedEntities(): Promise<MemoryItem[]> {
  await new MemoryDecayJob().run({ maxUsersPerRun: 5 });
  return (h.decayed as MemoryItem[]).filter((m) => m.source.collection === 'dynamic_entities');
}

beforeEach(() => {
  vi.mocked(findDuplicatesLSH).mockClear();
  h.decayed = [];
  h.held = new Set();
  h.rows = {
    bogle_users: [{ id: 'u1', data: {} }],
    [ENTITIES]: [entity('e1', 'Maya', 'Person', 1), entity('e2', 'Tampa', 'location', 2)],
  };
});

describe('nightly memory jobs read dynamic_entities as the writer stores them', () => {
  it("reads the caller's entities newest first, though none carries importance", async () => {
    expect((await decayedEntities()).map((m) => m.id)).toEqual(['entity_e2', 'entity_e1']);
  });

  it('a "Person" entity is a person memory, named by its name', async () => {
    const maya = (await decayedEntities()).find((m) => m.id === 'entity_e1');
    expect(maya?.type).toBe('person');
    expect(maya?.content).toContain('Maya');
  });

  it('a place stays an event memory', async () => {
    expect((await decayedEntities()).find((m) => m.id === 'entity_e2')?.type).toBe('event');
  });

  it('a held caller is still skipped: only the other caller is read', async () => {
    h.rows = {
      bogle_users: [
        { id: 'u1', data: {} },
        { id: 'u2', data: {} },
      ],
      [ENTITIES]: [entity('held1', 'Maya', 'Person', 1)],
      'bogle_users/u2/dynamic_entities': [entity('free1', 'Sam', 'person', 2)],
    };
    h.held = new Set(['u1']);
    expect((await decayedEntities()).map((m) => m.id)).toEqual(['entity_free1']);
  });

  it('a held caller is skipped by dedup', async () => {
    h.rows = {
      bogle_users: [
        { id: 'u1', data: {} },
        { id: 'u2', data: {} },
      ],
      [ENTITIES]: [entity('held1', 'Maya', 'Person', 1), entity('held2', 'Tampa', 'location', 2)],
      'bogle_users/u2/dynamic_entities': [
        entity('free1', 'Sam', 'person', 1),
        entity('free2', 'Ocala', 'location', 2),
      ],
    };
    h.held = new Set(['u1']);
    await new MemoryDeduplicationJob().run({ maxUsersPerRun: 5 });
    const scanned = vi
      .mocked(findDuplicatesLSH)
      .mock.calls.flatMap(([items]) => items.map((m) => m.id))
      .filter((id) => id.startsWith('entity_'));
    expect(scanned).toEqual(['entity_free2', 'entity_free1']);
  });
});

/**
 * buildUnifiedUserKnowledge reads a caller's people from dynamic_entities. It ordered by
 * lastSeenAt and read `value`; the writer stores neither, so it found nobody. Only Firestore is
 * a fake. (Nothing in the running agent calls this builder yet; the test pins the read.)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeRows } from '../../../memory/dynamic/__tests__/entity-store-fake.js';

const h = vi.hoisted(() => {
  const rows: Record<string, unknown> = {};
  return { rows };
});

vi.mock('../../../utils/firestore-utils.js', async (orig) => {
  const { fakeFirestore } = await import('../../../memory/dynamic/__tests__/entity-store-fake.js');
  return {
    ...(await orig<typeof import('../../../utils/firestore-utils.js')>()),
    getFirestoreDb: () => fakeFirestore(h.rows as FakeRows),
  };
});
// The test setup mocks this re-export on its own (src/tests/setup.ts).
vi.mock('../firestore-utils.js', async (orig) => {
  const { fakeFirestore } = await import('../../../memory/dynamic/__tests__/entity-store-fake.js');
  return {
    ...(await orig<typeof import('../firestore-utils.js')>()),
    getFirestoreDb: () => fakeFirestore(h.rows as FakeRows),
  };
});

const { buildUnifiedUserKnowledge } = await import('../unified-user-knowledge.js');

const U = 'bogle_users/u1';
const ONLY_DYNAMIC = {
  includeProfile: false,
  includeVoiceMemory: false,
  includePersonaMemories: false,
  includeCognitiveMemory: false,
  includeDynamicMemory: true,
  includeSuperhuman: false,
};
const people = async () => (await buildUnifiedUserKnowledge('u1', ONLY_DYNAMIC)).people;

beforeEach(() => {
  h.rows = {
    [`${U}/dynamic_entities`]: [
      { id: 'e1', data: { name: 'Maya', type: 'Person', extractedAt: '2026-12-01T10:00:00.000Z' } },
      {
        id: 'e2',
        data: { name: 'Tampa', type: 'location', extractedAt: '2026-12-02T10:00:00.000Z' },
      },
      { id: 'e3', data: { value: 'Sam', type: 'person' } },
    ],
    [`${U}/dynamic_relationships`]: [
      { id: 'r1', data: { source: 'User', target: 'Maya', type: 'sister' } },
    ],
  };
});

describe('unified knowledge: people from dynamic_entities as the writer stores them', () => {
  it('a "Person" entity named by name is one of their people', async () => {
    expect((await people()).map((p) => p.name)).toContain('Maya');
  });

  it('an older entity named by value, with no extractedAt, still counts', async () => {
    expect((await people()).map((p) => p.name)).toContain('Sam');
  });

  it('a relationship stored as source, target and type says how they are related', async () => {
    expect((await people()).find((p) => p.name === 'Maya')?.relationship).toBe('sister');
  });

  it('a place is not one of their people', async () => {
    expect((await people()).map((p) => p.name)).not.toContain('Tampa');
  });
});

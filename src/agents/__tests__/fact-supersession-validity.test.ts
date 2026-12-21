/**
 * Closing a replaced fact (invalidAt, #4664) needs FACT_SUPERSESSION and
 * MEMORY_VALIDITY both on: MEMORY_VALIDITY alone writes nothing. The real
 * after-call task and supersedeNewFacts, with an in-memory fact store.
 * Fictional caller and invented lines.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoredFact, SupersessionStore } from '../../memory/dynamic/fact-supersession.js';

type SupersessionMark = Parameters<SupersessionStore['markSuperseded']>[1][number];

const state = vi.hoisted(() => ({
  facts: [] as StoredFact[],
  marks: [] as SupersessionMark[],
}));
vi.mock('../../memory/storage/supersession-store.js', () => ({
  firestoreSupersessionStore: {
    facts: async () => state.facts,
    markSuperseded: async (_u: string, marks: SupersessionMark[]) => {
      state.marks.push(...marks);
    },
    cursor: async () => undefined,
    setCursor: async () => undefined,
  },
}));
vi.mock('../../services/llm-utils.js', () => ({
  callLLM: async () => '[{"older": "O1", "newer": "N1"}]',
}));
vi.mock('../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => ({
    collection: () => ({
      where: () => ({ get: async () => ({ docs: [] }) }),
      doc: () => ({ get: async () => ({ exists: false, data: () => undefined }) }),
    }),
  }),
}));

import '../after-call-register.js';
import { drainAfterCallTasks, runAfterCallTasks } from '../../services/session/after-call-tasks.js';

const call = {
  userId: 'riley-test',
  sessionId: 'riley-session',
  turns: [],
  startedAt: new Date('2027-01-04T02:30:00Z'),
};

const fresh = (): StoredFact[] => [
  {
    id: 'f-moved',
    entityName: 'User',
    key: 'home',
    value: 'Moved into the new apartment on Juniper Street',
    extractedAt: '2027-01-04T03:00:00.000Z',
  },
  {
    id: 'f-moving',
    entityName: 'User',
    key: 'move',
    value: 'Moving to a new apartment next month',
    extractedAt: '2026-12-07T01:05:00.000Z',
    validAt: '2026-12-31T15:00:00.000Z',
    invalidAt: '2027-01-31T15:00:00.000Z',
  },
];

async function afterCall(flags: Record<string, string>): Promise<SupersessionMark[]> {
  for (const [k, v] of Object.entries(flags)) vi.stubEnv(k, v);
  state.facts = fresh();
  state.marks = [];
  runAfterCallTasks(call);
  await drainAfterCallTasks(5_000);
  return state.marks;
}

afterEach(() => vi.unstubAllEnvs());

describe('closing needs both flags', () => {
  it('MEMORY_VALIDITY on, FACT_SUPERSESSION off: no mark, no invalidAt written', async () => {
    expect(await afterCall({ MEMORY_VALIDITY: 'on', FACT_SUPERSESSION: 'off' })).toEqual([]);
  });

  it('both on: the older fact is closed when the move was learned', async () => {
    expect(await afterCall({ MEMORY_VALIDITY: 'on', FACT_SUPERSESSION: 'on' })).toEqual([
      { id: 'f-moving', by: 'f-moved', invalidAt: '2027-01-04T03:00:00.000Z' },
    ]);
  });

  it('FACT_SUPERSESSION alone: marked as before, no invalidAt', async () => {
    expect(await afterCall({ MEMORY_VALIDITY: 'off', FACT_SUPERSESSION: 'on' })).toEqual([
      { id: 'f-moving', by: 'f-moved' },
    ]);
  });
});

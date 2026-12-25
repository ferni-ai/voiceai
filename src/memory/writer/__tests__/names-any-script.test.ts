/**
 * A fact about someone whose name isn't in Latin letters: from the extractor's document,
 * through the real writer and an in-memory Firestore, to what recall and the app read.
 * Fictional people.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { loadRecallSnapshot, storedTopic } from '../../recall/session-recall.js';
import { mapDynamicFact } from '../facts-dual-write.js';
import { proposeFact } from '../memory-writer.js';

const ON = { MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'off' };

async function recalled(names: string[], forget: string[] = []) {
  const { db, docs } = fakeFirestore();
  docs.set('bogle_users/u1', { displayName: 'Sam Rivera' });
  const outcomes: string[] = [];
  for (const [i, entityName] of names.entries()) {
    const doc = {
      entityName,
      key: 'city',
      value: `Town ${i}`,
      extractedAt: '2026-12-01T10:00:00Z',
    };
    const mapped = mapDynamicFact(doc, 'call-1', `f${i}`);
    if (mapped.op === 'noop') outcomes.push(mapped.reason);
    else {
      // eslint-disable-next-line no-await-in-loop -- one transaction at a time, as the dual write
      const result = await proposeFact(db, 'u1', mapped.proposal, ON);
      outcomes.push(result.ok ? result.op : result.reason);
    }
  }
  const store = {
    facts: async () => [],
    summaries: async () => [],
    forgotten: async () => forget.map(storedTopic),
    canonicalFacts: async () =>
      [...docs.entries()]
        .filter(([path]) => path.startsWith('bogle_users/u1/facts/'))
        .map(([path, data]) => ({ id: path.split('/').pop() ?? '', data })),
  };
  const { facts } = await loadRecallSnapshot(store, 'u1', 3, { MEMORY_ONE_STORE: 'on' });
  return { outcomes, facts: facts.map((f) => `${f.entity}: ${f.value}`).sort() };
}

beforeEach(() => {
  vi.stubEnv('FACT_NAMES_ANY_SCRIPT', 'on');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('facts about people with names in any script', () => {
  it('are stored and recalled under their own name', async () => {
    const { outcomes, facts } = await recalled(['李明', 'Ольга Смит', 'Łukasz', 'Rosa']);
    expect(outcomes).toEqual(['add', 'add', 'add', 'add']);
    expect(facts).toEqual(['Rosa: Town 3', 'Łukasz: Town 2', 'Ольга Смит: Town 1', '李明: Town 0']);
  });

  it('two people who share only the Latin part of their names stay two', async () => {
    const { facts } = await recalled(['Ольга Smith', 'Анна Smith']);
    expect(facts).toEqual(['Анна Smith: Town 1', 'Ольга Smith: Town 0']);
  });

  it('a caller who asked to forget someone is not told about them again', async () => {
    const { facts } = await recalled(['李明', 'Ольга Смит', 'Rosa'], ['李明', 'Ольга']);
    expect(facts).toEqual(['Rosa: Town 2']);
  });

  it('off: skipped, as before', async () => {
    vi.stubEnv('FACT_NAMES_ANY_SCRIPT', 'off');
    expect(await recalled(['李明'])).toEqual({ outcomes: ['subject'], facts: [] });
  });
});

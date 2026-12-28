/** Which canonical facts, as the real writer files them, came from one person's. Fictional people. */
import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { isSubjectNamed } from '../../domain/subject-id.js';
import { createFactCopies } from '../fact-copies.js';
import { mapDynamicFact } from '../facts-dual-write.js';
import { proposeFact } from '../memory-writer.js';

type Copies = ReturnType<typeof createFactCopies>;
/** Made from their dynamic facts and from no one else's. */
const onlyTheirsIn = (copies: Copies, fact: Record<string, unknown>): boolean => {
  const from = copies.madeFrom(fact);
  return from.theirs && !from.others;
};

type Said = readonly [
  entityName: string,
  key: string,
  value: string,
  factType?: string | undefined,
];

/** The canonical facts, by value, that came only from what was said about `person`. */
async function onlyTheirs(person: string, said: readonly Said[], v2: 'on' | 'off', names = 'off') {
  const { db, docs } = fakeFirestore();
  docs.set('bogle_users/u1', { displayName: 'Sam Rivera' });
  const copies = createFactCopies();
  for (const [i, [entityName, key, value, factType]] of said.entries()) {
    const doc = { entityName, key, value, factType, extractedAt: '2026-12-01T10:00:00.000Z' };
    const flags = { FACT_NAMES_ANY_SCRIPT: names, ONE_STORE_FIDELITY: 'on' };
    const mapped = mapDynamicFact(doc, `call-${i}`, `f${i}`, undefined, flags);
    if (mapped.op === 'noop') throw new Error(mapped.reason);
    const env = { MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: v2 };
    // eslint-disable-next-line no-await-in-loop -- one transaction at a time, as the dual write
    expect(await proposeFact(db, 'u1', mapped.proposal, env)).toMatchObject({ ok: true });
    copies.add(`f${i}`, doc, entityName === person);
  }
  return [...docs.entries()]
    .filter(
      ([path, fact]) => path.startsWith('bogle_users/u1/facts/') && onlyTheirsIn(copies, fact)
    )
    .map(([, fact]) => fact.value)
    .sort();
}

describe.each(['off', 'on'] as const)('facts written with ONTOLOGY_CLAIM_V2 %s', (v2) => {
  it('are found under a key that lost part of the name, whatever they are about', async () => {
    const said: Said[] = [
      ['Łukasz', 'pet', 'a  greyhound'],
      ['Łukasz', 'race', 'ran a 10k', v2 === 'on' ? 'event' : undefined], // v1 has no events,
      ['Smith', 'pet', 'a parrot'],
      ['user', 'pet', 'a cat'],
    ];
    expect(await onlyTheirs('Łukasz', said, v2)).toEqual(['a greyhound', 'race: ran a 10k']);
    expect(await onlyTheirs('Łukasz', said, v2, 'on')).toEqual(['a greyhound', 'race: ran a 10k']);
  });

  it("leave out what is another Smith's, or both Smiths'", async () => {
    const said: Said[] = [
      ['Ольга Smith', 'pet', 'a greyhound'],
      ['Ольга Smith', 'pet', 'a cat'],
      ['Smith', 'pet', 'a cat'],
      ['Smith', 'pet', 'a parrot'],
    ];
    expect(await onlyTheirs('Ольга Smith', said, v2)).toEqual(['a greyhound']);
  });
});

it('a fact that names its sources goes by them, not by its key and value', () => {
  const copies = createFactCopies();
  copies.add('f1', { entityName: 'Łukasz', key: 'pet', value: 'a cat' }, true);
  const filed = (ref: string) => ({ subjectId: 'entity:ukasz', value: 'a cat', sourceRefs: [ref] });
  expect(onlyTheirsIn(copies, { ...filed('dynamic_facts:f1'), value: 'two cats' })).toBe(true);
  expect(onlyTheirsIn(copies, filed('dynamic_facts:f2'))).toBe(false);
});

it('a name with no letters names no one', () => {
  expect(isSubjectNamed('entity:', '!!!')).toBe(false);
});

/**
 * One person, two extractors: dynamic_facts files Nadia as entity:nadia, world_facts as
 * person:nadia. FACT_ONE_PERSON=on makes the writer compare a new fact with both. The real
 * writer over an in-memory Firestore; every name is made up.
 */
import { describe, expect, it } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';
import { buildProvenanceSpan } from '../../domain/provenance.js';
import { getCurrentFacts } from '../../facts/facts-store.js';
import { proposeFact, type FactProposal } from '../memory-writer.js';

const V2 = { MEMORY_FACTS: 'on', ONTOLOGY_CLAIM_V2: 'on', FACT_ONE_PERSON: 'on' };
const V1 = { ...V2, ONTOLOGY_CLAIM_V2: 'off' };
type Env = Record<string, string>;

function caller(env: Env) {
  const { db, docs } = fakeFirestore();
  docs.set('bogle_users/u1', { displayName: 'Sam Rivera' });
  let day = 0;
  /** A later day each time, as calls come in. */
  const heard = async (
    subjectId: string,
    attribute: FactProposal['attribute'],
    value: string,
    more: Partial<FactProposal> = {}
  ) => {
    day += 1;
    const at = new Date(Date.UTC(2026, 9, day));
    const result = await proposeFact(
      db,
      'u1',
      {
        subjectId,
        attribute,
        value,
        source: subjectId.startsWith('person:') ? 'world_facts' : 'dynamic_facts',
        provenance: 'user_said',
        sourceKey: `call-${day}:0`,
        at,
        provenanceSpan: buildProvenanceSpan({
          speaker: 'caller',
          sourceKind: 'voice_turn',
          sessionId: `call-${day}`,
          turnId: 't1',
          utteredAt: at.toISOString(),
          quote: `made up: ${value}`,
          kind: 'evidence',
        }),
        ...more,
      },
      env
    );
    if (!result.ok) throw new Error(result.reason);
    return result;
  };
  const current = async (attribute: FactProposal['attribute']) =>
    (await getCurrentFacts(db, 'u1', undefined, attribute, env))
      .map((f) => `${f.subjectId} ${f.value}`)
      .sort();
  return { heard, current, docs };
}

describe.each([
  ['claims', V2],
  ['version 1 facts', V1],
])('one person under two keys (%s)', (_name, env) => {
  it.each([
    ['entity:nadia', 'person:nadia'],
    ['person:nadia', 'entity:nadia'],
  ])('a move heard as %s and then %s leaves one city', async (first, second) => {
    const { heard, current } = caller(env);
    await heard(first, 'city', 'Denver');
    expect((await heard(second, 'city', 'Austin')).op).toBe('update');
    expect(await current('city')).toEqual([`${second} Austin`]);
  });

  it('the same thing said twice is stored once', async () => {
    const { heard, current } = caller(env);
    await heard('entity:nadia', 'goal', 'open a bakery');
    expect((await heard('person:nadia', 'goal', 'Open a bakery')).op).toBe('noop');
    expect(await current('goal')).toEqual(['entity:nadia open a bakery']);
  });

  it('off: each key keeps its own city, as before', async () => {
    const { heard, current } = caller({ ...env, FACT_ONE_PERSON: 'off' });
    await heard('entity:nadia', 'city', 'Denver');
    await heard('person:nadia', 'city', 'Austin');
    expect(await current('city')).toEqual(['entity:nadia Denver', 'person:nadia Austin']);
  });

  it('a friend and a dog with one name stay apart', async () => {
    const { heard, current } = caller(env);
    await heard('entity:max', 'relation', 'dog');
    await heard('person:max', 'relation', 'friend');
    await heard('entity:max', 'city', 'Denver');
    await heard('person:max', 'city', 'Austin');
    expect(await current('relation')).toEqual(['entity:max dog', 'person:max friend']);
    expect(await current('city')).toEqual(['entity:max Denver', 'person:max Austin']);
  });

  it('a relation stated with the new fact counts, before it is on file', async () => {
    const { heard, current } = caller(env);
    await heard('entity:max', 'relation', 'dog');
    await heard('entity:max', 'city', 'Denver');
    await heard('person:max', 'city', 'Austin', { relationship: 'friend' });
    expect(await current('city')).toEqual(['entity:max Denver', 'person:max Austin']);
  });

  it('two words for one relation are the same person', async () => {
    const { heard, current } = caller(env);
    await heard('entity:rosa', 'relation', 'mom');
    await heard('entity:rosa', 'city', 'Denver');
    await heard('person:rosa', 'city', 'Austin', { relationship: 'mother' });
    expect(await current('city')).toEqual(['person:rosa Austin']);
  });

  it('a relation that has ended still says who it is', async () => {
    const { heard, current } = caller(env);
    await heard('entity:leo', 'relation', 'boyfriend');
    await heard('entity:leo', 'relation', 'husband');
    await heard('entity:leo', 'city', 'Denver');
    await heard('person:leo', 'city', 'Austin', { relationship: 'boyfriend' });
    expect(await current('city')).toEqual(['person:leo Austin']);
  });

  it('a relation the caller took back does not', async () => {
    const { heard, current, docs } = caller(env);
    await heard('entity:leo', 'relation', 'boss');
    for (const [path, doc] of docs) {
      if (path.includes('/facts/')) docs.set(path, { ...doc, forgottenAt: '2026-10-02T00:00:00Z' });
    }
    await heard('entity:leo', 'relation', 'cousin');
    await heard('entity:leo', 'city', 'Denver');
    await heard('person:leo', 'city', 'Austin', { relationship: 'boss' });
    expect(await current('city')).toEqual(['entity:leo Denver', 'person:leo Austin']);
  });

  it('two cities already on file from before the flag are both replaced', async () => {
    const mixed: Env = { ...env, FACT_ONE_PERSON: 'off' };
    const { heard, current } = caller(mixed);
    await heard('entity:nadia', 'city', 'Denver');
    await heard('person:nadia', 'city', 'Austin');
    mixed.FACT_ONE_PERSON = 'on';
    await heard('person:nadia', 'city', 'Boise');
    expect(await current('city')).toEqual(['person:nadia Boise']);
  });

  it('another person, the caller and a place are never compared', async () => {
    const { heard, current } = caller(env);
    await heard('self', 'city', 'Denver');
    await heard('entity:self', 'city', 'Reno');
    await heard('person:nadia', 'city', 'Austin');
    await heard('person:nadian', 'city', 'Boise');
    await heard('place:nadia', 'city', 'Tulsa');
    expect(await current('city')).toHaveLength(5);
  });
});

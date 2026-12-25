import { describe, expect, it } from 'vitest';
import { factSentence, relationsOf } from '../fact-sentence.js';

const fact = (entity: string, key: string, value: string) => ({ entity, key, value });

describe('factSentence', () => {
  it.each([
    [fact('User', 'city', 'Leeds'), 'I live in Leeds.'],
    [fact('Dana', 'employer', 'Juniper Health.'), 'Dana works at Juniper Health.'],
    [fact('User', 'gym_schedule', 'Tuesdays at noon'), 'My gym schedule: Tuesdays at noon.'],
    [fact('Dana', 'favorite_tea', 'oolong'), "Dana's favorite tea: oolong."],
  ])('%o reads "%s"', (f, sentence) => {
    expect(factSentence(f)).toBe(sentence);
  });

  it('says who someone is to the caller, from any fact that states it', () => {
    const facts = [fact('Omar', 'relation', 'brother of user'), fact('Omar', 'city', 'Porto')];
    const relations = relationsOf(facts);
    expect(facts.map((f) => factSentence(f, relations))).toEqual([
      'Omar is my brother.',
      'My brother Omar lives in Porto.',
    ]);
  });
});

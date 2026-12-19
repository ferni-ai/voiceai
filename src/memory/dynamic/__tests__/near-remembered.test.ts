import { describe, expect, it } from 'vitest';
import { MAX_NEAR, nearRemembered, quotableLine } from '../near-remembered.js';

const fact = (entityName: string, key: string, value: string) => ({
  data: { entityName, key, value },
});

describe('nearRemembered', () => {
  it('most shared words first, whole words only', () => {
    const facts = [
      fact('Rex', 'species', 'dog'),
      fact('Diana', 'birthday', 'May 3'),
      fact('Diana', 'relation', 'sister'),
      fact('user', 'hobby', 'dogsledding'),
    ];
    expect(nearRemembered(facts, ['my sister Diana', 'her name is Dana'])).toEqual([
      'Diana: relation = sister',
      'Diana: birthday = May 3',
    ]);
    expect(nearRemembered(facts, ['the dog'])).toEqual(['Rex: species = dog']);
  });

  it('at most MAX_NEAR lines, and none for words that say nothing', () => {
    const facts = ['a', 'b', 'c', 'd', 'e'].map((k) => fact('Mom', k, 'Florida'));
    expect(nearRemembered(facts, ['Florida'])).toHaveLength(MAX_NEAR);
    expect(nearRemembered(facts, ['that thing I said'])).toEqual([]);
  });

  it("the caller's own fact under their name, else 'them'", () => {
    expect(quotableLine({ entityName: 'user', key: 'job', value: 'nurse' })).toBe(
      'them: job = nurse'
    );
    expect(quotableLine({ entityName: 'speaker', key: 'job', value: 'nurse' }, 'Sam')).toBe(
      'Sam: job = nurse'
    );
    expect(quotableLine({ entityName: 'user', key: '', value: 'likes tea' })).toBe('likes tea');
  });
});

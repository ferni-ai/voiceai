import { describe, expect, it } from 'vitest';
import { isStandInSubject } from '../person-name.js';

describe('isStandInSubject', () => {
  it('is true for pronouns, placeholders and numbers (prod 2026-12-21)', () => {
    for (const name of [
      'They',
      'he',
      'them',
      'unnamed entities',
      'Unnamed Entities',
      'an unnamed entity',
      'the they',
      'Unknown person',
      'someone',
      'the item',
      '9',
      '12345',
      '...',
    ]) {
      expect(isStandInSubject(name), name).toBe(true);
    }
  });

  it('is false for the caller, people, relations and things', () => {
    for (const name of ['User', 'Speaker', 'I', 'Dana', 'Mom', 'my brother', 'spiders', 'Zoom']) {
      expect(isStandInSubject(name), name).toBe(false);
    }
  });

  it("is false for the caller's own household: we, us, our", () => {
    for (const name of ['We', 'us', 'our']) expect(isStandInSubject(name), name).toBe(false);
  });

  it('is false for names that only start with a placeholder word', () => {
    for (const name of [
      'Everybody Loves Raymond',
      'Unknown Mortal Orchestra',
      'Something Corporate',
      'Unknown Person Records',
    ]) {
      expect(isStandInSubject(name), name).toBe(false);
    }
  });

  it('is false for a placeholder before a relation', () => {
    for (const name of ["someone's mom", 'unknown mom', "anyone's dad", 'unnamed sister']) {
      expect(isStandInSubject(name), name).toBe(false);
    }
  });

  it('is false for a year', () => {
    for (const name of ['2020', '1999']) expect(isStandInSubject(name), name).toBe(false);
  });
});

describe('isStandInSubject after an article', () => {
  it('keeps a lone article that is a name, and the caller or a name after an article', () => {
    for (const name of ['An', 'the we', 'The I', 'a Sam', 'The Beatles', 'the 2020']) {
      expect(isStandInSubject(name), name).toBe(false);
    }
  });
});

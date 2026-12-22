import { describe, expect, it } from 'vitest';
import { isStandInSubject } from '../person-name.js';

describe('isStandInSubject', () => {
  it('is true for pronouns, placeholders and numbers (prod 2026-12-21)', () => {
    for (const name of [
      'They',
      'he',
      'unnamed entities',
      'Unknown person',
      'someone',
      'the item',
      '9',
    ]) {
      expect(isStandInSubject(name), name).toBe(true);
    }
  });

  it('is false for the caller, people, relations and things', () => {
    for (const name of ['User', 'Speaker', 'I', 'Dana', 'Mom', 'my brother', 'spiders', 'Zoom']) {
      expect(isStandInSubject(name), name).toBe(false);
    }
  });
});

/** The key a person's facts are filed under, and read back from, in any script. Made-up names. */
import { describe, expect, it } from 'vitest';
import { cutDownSlug, isSubjectId, nameSlug, subjectWords } from '../subject-id.js';

const ON = { FACT_NAMES_ANY_SCRIPT: 'on' };

describe('nameSlug', () => {
  it.each([
    ['李明', '李明'],
    ['Ольга Смит', 'ольга-смит'],
    ['Ольга Smith', 'ольга-smith'],
    ['Łukasz', 'łukasz'],
    ['रेखा', 'रेखा'],
    ['محمد', 'محمد'],
  ])('keeps the letters of %s', (name, slug) => {
    expect(nameSlug(name, ON)).toBe(slug);
  });

  it.each(['Sam Rivera', "O'Brien", 'José', 'Zoë-Ann', 'Studio 54', '!!!'])(
    'files %s where it was filed before',
    (name) => {
      expect(nameSlug(name, ON)).toBe(nameSlug(name, {}));
    }
  );

  it('off: as before, only ASCII letters are kept', () => {
    expect(['李明', 'Ольга Smith', 'Łukasz', 'José'].map((n) => nameSlug(n, {}))).toEqual([
      '',
      'smith',
      'ukasz',
      'jose',
    ]);
  });

  it('a very long name still makes a key that can be stored, never half a character', () => {
    const slug = nameSlug('𠮷'.repeat(300), ON);
    expect(slug).toBe('𠮷'.repeat(80));
    expect(isSubjectId(`person:${slug}`)).toBe(true);
  });
});

describe('reading a key back', () => {
  it.each([
    ['person:sam-rivera', 'Sam Rivera'],
    ['entity:ольга-смит', 'Ольга Смит'],
    ['person:łukasz', 'Łukasz'],
    ['person:李明', '李明'],
    ['entity:रेखा', 'रेखा'],
    ['person:', ''],
  ])('%s is "%s"', (key, name) => {
    expect(subjectWords(key)).toBe(name);
  });

  it('a key holds letters and digits of any script, and nothing that could break a path', () => {
    expect(['self', 'person:李明', 'entity:रेखा'].every(isSubjectId)).toBe(true);
    expect(['', 'a b', 'a/b', 'person:"x"', 'x'.repeat(201), 7].some(isSubjectId)).toBe(false);
  });
});

describe('cutDownSlug', () => {
  it.each([
    ['Łukasz', { slug: 'ukasz', whole: true }],
    ['Søren Berg', { slug: 's-ren-berg', whole: true }],
    ['Ольга Smith', { slug: 'smith', whole: false }],
    ['李明', null],
    ['José', null],
    ['Mary-Jane', null],
  ])('%s with the names flag off', (name, cut) => {
    expect(cutDownSlug(name)).toEqual(cut);
  });
});

/** askedCallWord: the one reader of "did you call my dad?" (call-asked.ts). */
import { describe, expect, it } from 'vitest';
import { askedCallWord } from '../call-asked.js';

describe('askedCallWord', () => {
  it.each([
    ['Did you call my dad?', 'dad'],
    ['did you ever reach Sam', 'Sam'],
    ['How did it go with my mom?', 'mom'],
    ['how’d the call with the dentist go', 'dentist'],
    ['What did Rosa say?', 'Rosa'],
    ['Did my sister pick up?', 'sister'],
  ])('%j asks about a call to %j', (words, word) => {
    expect(askedCallWord(words)).toEqual({ word });
  });

  it('a pronoun asks about a call but names no one', () => {
    expect(askedCallWord('Did she pick up?')).toEqual({});
  });

  it.each(['Can you call my dad?', 'What did you say?', 'I called my mom yesterday.'])(
    '%j does not ask about a call Ferni made',
    (words) => {
      expect(askedCallWord(words)).toBeNull();
    }
  );
});

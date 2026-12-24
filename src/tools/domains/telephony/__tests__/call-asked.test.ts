/** askedCallWord: the one reader of "did you call my dad?" (call-asked.ts). */
import { describe, expect, it } from 'vitest';
import { askedCallWord } from '../call-asked.js';

describe('askedCallWord', () => {
  it.each([
    ['Did you call my dad?', 'dad', true],
    ['did you ever reach Sam', 'Sam', true],
    ['how’d the call with the dentist go', 'dentist', true],
    ['How did the call go with my aunt?', 'aunt', true],
    // these also fit an everyday question about someone, so they are not sure
    ['How did it go with my mom?', 'mom', false],
    ['What did Rosa say?', 'Rosa', false],
    ['Did my sister pick up?', 'sister', false],
    ['What did my doctor say about my knee, do you remember?', 'doctor', false],
    ['Did my landlord answer about the lease?', 'landlord', false],
  ])('%j asks about a call to %j (sure: %s)', (words, word, sure) => {
    expect(askedCallWord(words)).toEqual({ word, sure });
  });

  it('a pronoun asks about a call but names no one', () => {
    expect(askedCallWord('Did she pick up?')).toEqual({ sure: false });
    expect(askedCallWord('Did you reach her?')).toEqual({ sure: true });
  });

  it.each(['Can you call my dad?', 'What did you say?', 'I called my mom yesterday.'])(
    '%j does not ask about a call Ferni made',
    (words) => {
      expect(askedCallWord(words)).toBeNull();
    }
  );
});

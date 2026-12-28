import { describe, expect, it } from 'vitest';
import { callerSaysGoodbye, callerSignsOff, ferniSaysGoodbye } from '../goodbye-phrases.js';

const ON = { GOODBYE_WORDS_WIDE: 'on' };
const OFF = {};

/** Sign-offs the strict lists missed, so the call stayed open (#6437). */
const CALLER_WIDE = [
  'Good bye.',
  'Okay, good bye Ferni.',
  "I'm gonna go.",
  "Okay I'm going to go now.",
  "I'm gonna hop off.",
  "Okay, I'm heading out.",
  'Peace.',
  'Alright, peace out.',
  'Night.',
  'Okay, gonna go.',
];
const FERNI_WIDE = [
  'Later, Mara!',
  'Okay, see ya!',
  'Sleep well, Mara.',
  'Anytime. Until next time.',
  'Enjoy the rest of your day!',
  'Have a great afternoon.',
];

describe('GOODBYE_WORDS_WIDE', () => {
  it.each(CALLER_WIDE)('caller "%s" is a goodbye only with the flag on', (line) => {
    expect(callerSaysGoodbye(line, OFF)).toBe(false);
    expect(callerSaysGoodbye(line, ON)).toBe(true);
  });

  it.each(FERNI_WIDE)('Ferni "%s" is a goodbye only with the flag on', (line) => {
    expect(ferniSaysGoodbye(line, OFF)).toBe(false);
    expect(ferniSaysGoodbye(line, ON)).toBe(true);
  });

  it('"good bye" alone is a sign-off with the flag on', () => {
    expect(callerSignsOff('Good bye.', OFF)).toBe(false);
    expect(callerSignsOff('Good bye.', ON)).toBe(true);
  });

  it.each([
    'goodbye to my old job',
    'say bye to grandma for me',
    "I'm heading out to dinner with my sister later",
    "I'm gonna go to the gym after this",
    'I had a rough night',
    'peace and quiet is all I want',
    'good bye?',
  ])('caller "%s" is still not a goodbye with the flag on', (line) => {
    expect(callerSaysGoodbye(line, ON)).toBe(false);
  });

  it.each([
    "I'll remind you later.",
    'We can talk about that later, okay.',
    'Later, want me to text you?',
    'See ya tomorrow?',
    'Did you sleep well?',
  ])('Ferni "%s" is still not a goodbye with the flag on', (line) => {
    expect(ferniSaysGoodbye(line, ON)).toBe(false);
  });

  it('the goodbyes the strict lists already knew stay goodbyes both ways', () => {
    for (const env of [OFF, ON]) {
      expect(callerSaysGoodbye('Okay, bye Ferni.', env)).toBe(true);
      expect(callerSaysGoodbye('Alright, I gotta go.', env)).toBe(true);
      expect(ferniSaysGoodbye('Bye Mara! Talk soon.', env)).toBe(true);
    }
  });
});

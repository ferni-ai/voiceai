/**
 * A concierge call's confirmation code and waitlist place are read back to the caller. The
 * patterns were /g and read with match(), which drops capture groups, so no code was ever
 * extracted and a spelled-out waitlist place was lost. All replies here are fictional.
 */
import { describe, expect, it } from 'vitest';

import { parseTranscript } from '../parser/transcript-parser.js';

const code = (t: string, domain: 'hotel' | 'restaurant' | 'healthcare' = 'hotel') =>
  parseTranscript(t, domain, 'Harbor Inn').data.confirmationNumber;
const waitlist = (t: string) => {
  const { data } = parseTranscript(t, 'restaurant', 'Harbor Grill');
  return { waitlist: data.waitlist, position: data.waitlistPosition };
};

describe('concierge confirmation code', () => {
  it.each([
    ['Your confirmation number is ABC123.', 'ABC123'],
    ['Booking number: XK7Q42, see you then.', 'XK7Q42'],
    ['Your reference is RZ-5521.', 'RZ-5521'],
    ['Okay, your code is mt4419 for the table.', 'MT4419'],
  ])('%s -> %s', (reply, expected) => {
    expect(code(reply)).toBe(expected);
  });

  it('reads the code for restaurant and healthcare replies too', () => {
    expect(code('Your confirmation number is ABC123.', 'restaurant')).toBe('ABC123');
    expect(code('Your confirmation number is ABC123.', 'healthcare')).toBe('ABC123');
  });

  it('never takes the word "number" as the code', () => {
    expect(code('Your confirmation number is ABC123.')).not.toBe('NUMBER');
    expect(code('Your confirmation number is pending.')).toBeUndefined();
  });

  it.each([
    'Confirmation number is coming by email.',
    'No confirmation yet, call us back at 555-0142.',
    'Thanks, we will see you Friday.',
  ])('no code in: %s', (reply) => {
    expect(code(reply)).toBeUndefined();
  });

  it('gives the same code on every parse', () => {
    const reply = 'Your confirmation number is ABC123.';
    expect([1, 2, 3].map(() => code(reply))).toEqual(['ABC123', 'ABC123', 'ABC123']);
  });
});

describe('concierge waitlist place', () => {
  const ORDINALS = [
    'first',
    'second',
    'third',
    'fourth',
    'fifth',
    'sixth',
    'seventh',
    'eighth',
    'ninth',
    'tenth',
  ];

  it.each(ORDINALS.map((w, i) => [w, i + 1] as const))(
    '"%s on the list" is place %i',
    (word, place) => {
      expect(waitlist(`We're full, but I can put you ${word} on the list.`)).toEqual({
        waitlist: true,
        position: place,
      });
    }
  );

  it('reads digit places', () => {
    expect(waitlist("You're 2nd on the list.").position).toBe(2);
    expect(waitlist("You're waitlist position 4.").position).toBe(4);
  });

  it('reads a digit place that follows letters, as before', () => {
    // Main reads "table A12 on the list" as place 12; the move keeps that.
    expect(waitlist('Got it, table A12 on the list.')).toEqual({ waitlist: true, position: 12 });
  });

  it('no waitlist in a plain no', () => {
    expect(waitlist("Sorry, we're fully booked.").waitlist).toBe(false);
  });
});

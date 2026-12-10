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

  // A spelled place counts only after a place anchor ("you're", "you'd be", "put you"), so a
  // filler or a line about someone else never reads as the caller's place. Main gives no place
  // for any of these.
  it.each([
    'Hold on, one second on the list here, let me look.',
    'Sorry, it froze for a millisecond on the list screen.',
    'First of all, first on the list is the Patel party.',
    'The third on the waitlist just cancelled, so it moves quickly.',
    'At the third ring on the list we pick up, usually.',
  ])('no place from a filler or another party: %s', (reply) => {
    expect(waitlist(reply).position).toBeUndefined();
  });

  it('reads spelled ordinals as whole words only', () => {
    expect(waitlist('Sorry, it froze for a millisecond on the list screen.').waitlist).toBe(false);
  });

  it.each([
    ["You're third on the list.", 3],
    ['You’re second on the waitlist.', 2],
    ["You'd be the fourth on the list.", 4],
    ['You are tenth on the list.', 10],
    ["You're seventh in line.", 7],
    ["I've put you ninth on the waitlist.", 9],
    ["Okay, you'll be sixth on the list.", 6],
  ])('anchored place: %s -> %i', (reply, place) => {
    expect(waitlist(reply)).toEqual({ waitlist: true, position: place });
  });

  // The other ways a host tells the caller their place: a verb that places "you", or "you're"
  // with "now" / "currently" / "still".
  it.each([
    ['I can get you third on the list.', 3],
    ['That puts you fifth on the waitlist.', 5],
    ['The system has you down as second on the list.', 2],
    ['We can fit you in fourth on the waitlist.', 4],
    ["I'll slot you in sixth on the list.", 6],
    ['Let me pencil you in eighth on the list.', 8],
    ['I can squeeze you in ninth on the waitlist.', 9],
    ["I've added you seventh on the list.", 7],
    ["We've moved you up to second on the list.", 2],
    ['I can bump you up to first on the list.', 1],
    ['That makes you third on the list.', 3],
    ["You're now fourth in line.", 4],
    ["You're currently tenth on the waitlist.", 10],
    ["You're still second on the list.", 2],
    ['We have you down as third on the list.', 3],
    ["I've got you second on the list.", 2],
  ])('place said to the caller: %s -> %i', (reply, place) => {
    expect(waitlist(reply)).toEqual({ waitlist: true, position: place });
  });

  it.each([
    "I'll get you a menu, third table on the left.",
    'Let me get you the host, first on the list is the Patel party.',
    'I can fit you at the bar, but second on the list is ahead of you.',
    'We moved you to a booth, so the third on the list moves up.',
  ])('no place when the verb places "you" somewhere else: %s', (reply) => {
    expect(waitlist(reply).position).toBeUndefined();
  });

  it('no waitlist in a plain no', () => {
    expect(waitlist("Sorry, we're fully booked.").waitlist).toBe(false);
  });
});

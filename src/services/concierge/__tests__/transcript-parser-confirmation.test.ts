/**
 * A concierge call's confirmation code and waitlist place are read back to the caller. The
 * patterns were /g and read with match(), which drops capture groups, so no code was ever
 * extracted. A waitlist place is read from digits only; a spelled ordinal marks a waitlist but
 * never a place (#4977). All replies here are fictional.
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

  it('reads digit places', () => {
    expect(waitlist("You're 2nd on the list.").position).toBe(2);
    expect(waitlist("You're waitlist position 4.").position).toBe(4);
  });

  it('reads a digit place that follows letters, as before', () => {
    // Main reads "table A12 on the list" as place 12; the move keeps that.
    expect(waitlist('Got it, table A12 on the list.')).toEqual({ waitlist: true, position: 12 });
  });

  // Any whole-word spelled ordinal, first through tenth, before "on the list", "on the
  // waitlist", "on the waiting list" or "in line" marks a waitlist on its own, with no place.
  it.each(
    ORDINALS.flatMap((w) => [
      `We're full, but I can put you ${w} on the list.`,
      `${w[0].toUpperCase()}${w.slice(1)} on the waiting list, last I checked.`,
      `Looks like ${w} in line.`,
    ])
  )('spelled ordinal marks a waitlist with no place: %s', (reply) => {
    expect(waitlist(reply)).toEqual({ waitlist: true, position: undefined });
  });

  // How a host might say a place to the caller: still a waitlist, never a spelled place.
  it.each([
    "You're third on the list.",
    'You’re second on the waitlist.',
    "You'd be the fourth on the list.",
    'You are tenth on the list.',
    "You're seventh in line.",
    "I've put you ninth on the waitlist.",
    "Okay, you'll be sixth on the list.",
    'I can get you third on the list.',
    'That puts you fifth on the waitlist.',
    'The system has you down as second on the list.',
    'We can fit you in fourth on the waitlist.',
    "I'll slot you in sixth on the list.",
    'Let me pencil you in eighth on the list.',
    'I can squeeze you in ninth on the waitlist.',
    "I've added you seventh on the list.",
    "We've moved you up to second on the list.",
    'I can bump you up to first on the list.',
    'That makes you third on the list.',
    "You're now fourth in line.",
    "You're currently tenth on the waitlist.",
    "You're still second on the list.",
    'We have you down as third on the list.',
    "I've got you second on the list.",
  ])('waitlist with no spelled place: %s', (reply) => {
    expect(waitlist(reply)).toEqual({ waitlist: true, position: undefined });
  });

  it('never reads a place from a spelled ordinal', () => {
    const replies = ORDINALS.flatMap((w) => [
      `You're ${w} on the list.`,
      `I can get you ${w} on the waitlist.`,
      `We have you down as ${w} on the waiting list.`,
      `You'd be the ${w} in line.`,
      `${w} on the list`,
    ]);
    expect(replies.map((r) => waitlist(r).position).filter((p) => p !== undefined)).toEqual([]);
  });

  it.each([
    'Hold on, one second on the list here, let me look.',
    'First of all, first on the list is the Patel party.',
    'The third on the waitlist just cancelled, so it moves quickly.',
    'At the third ring on the list we pick up, usually.',
    "I'll get you a menu, third table on the left.",
    'Let me get you the host, first on the list is the Patel party.',
    'I can fit you at the bar, but second on the list is ahead of you.',
    'We moved you to a booth, so the third on the list moves up.',
  ])('no place from a filler or another party: %s', (reply) => {
    expect(waitlist(reply).position).toBeUndefined();
  });

  it('reads spelled ordinals as whole words only', () => {
    expect(waitlist('Sorry, it froze for a millisecond on the list screen.').waitlist).toBe(false);
  });

  it('no waitlist in a plain no', () => {
    expect(waitlist("Sorry, we're fully booked.").waitlist).toBe(false);
  });
});

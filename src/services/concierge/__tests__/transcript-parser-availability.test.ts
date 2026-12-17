/**
 * Availability is scored from pattern hits. The patterns were /g and only ever .test()ed, so a
 * repeated parse of the same reply started past the match and scored the business unavailable.
 */
import { describe, expect, it } from 'vitest';

import { parseTranscript } from '../parser/transcript-parser.js';

const YES = 'Yes, we have availability on the twelfth.';
const NO = 'Sorry, we are fully booked that week.';
const available = (t: string, domain: 'hotel' | 'restaurant' | 'healthcare') =>
  parseTranscript(t, domain, 'Harbor Inn').data.available;

describe('concierge availability: the same answer on every parse', () => {
  it.each(['hotel', 'restaurant', 'healthcare'] as const)(
    '%s: a yes is available three times',
    (d) => {
      expect([1, 2, 3].map(() => available(YES, d))).toEqual([true, true, true]);
    }
  );

  it('a no is unavailable three times', () => {
    expect([1, 2, 3].map(() => available(NO, 'hotel'))).toEqual([false, false, false]);
  });

  it('a "no rooms" line weighs the same on every parse', () => {
    // One positive hit ("can help") against the last negative pattern only: a tie, so unavailable.
    const TIE = 'We can help, but there are no rooms that week.';
    expect([1, 2, 3].map(() => available(TIE, 'hotel'))).toEqual([false, false, false]);
  });

  it('a shorter yes after a long one is still available', () => {
    expect(available(`${'Let me check the calendar for you. '.repeat(6)}${YES}`, 'hotel')).toBe(
      true
    );
    expect(available(YES, 'hotel')).toBe(true);
  });
});

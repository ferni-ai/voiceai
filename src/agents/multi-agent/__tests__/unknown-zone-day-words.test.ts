/**
 * #4648: with no caller zone, the greeting's "last time you talked", the system prompt's
 * last-call line and whenSaid used to count calendar days in UTC and state them as the
 * caller's own: 6 pm Monday to 8 pm Tuesday Eastern read as "2 days ago". They now say only
 * the time passed. With the zone known, the calendar words are unchanged (the controls).
 */
import { describe, expect, it } from 'vitest';

import { whenSaid } from '../../../understanding/temporal/memory-time.js';
import { callerHistory, greetingFacts } from '../greeting-direction.js';
import { lastCallAwareness } from '../welcome-back.js';

const DAY_WORD = /today|yesterday|\b\d+ days ago/;
const EASTERN = 'America/New_York';
const MON_6PM = new Date('2028-03-06T23:00:00Z'); // 6 pm Monday Eastern
const TUE_8PM = new Date('2028-03-08T01:00:00Z'); // 8 pm Tuesday Eastern, Wednesday in UTC

const lastTalked = (zone?: string): string | undefined =>
  greetingFacts(
    '',
    undefined,
    callerHistory({ totalConversations: 3, lastContact: MON_6PM }, TUE_8PM, zone)
  )['last time you talked'];

describe('the greeting: last time you talked', () => {
  it.each([undefined, 'Not/AZone'])('zone %s: about a day, no calendar-day word', (zone) => {
    expect(lastTalked(zone)).toBe('about a day ago');
    expect(lastTalked(zone)).not.toMatch(DAY_WORD);
  });

  it('control: in their zone it is yesterday', () => {
    expect(lastTalked(EASTERN)).toBe('yesterday');
  });

  it('what is recalled is unchanged: the same calls, day count and topic', () => {
    const profile = { totalConversations: 3, lastContact: MON_6PM, lastCallerSummary: 'the move' };
    const [none, known] = [
      callerHistory(profile, TUE_8PM),
      callerHistory(profile, TUE_8PM, EASTERN),
    ];
    expect({ ...none, lastTalked: undefined }).toEqual({
      ...known,
      lastTalked: undefined,
      daysSince: 2,
    });
    expect(known?.daysSince).toBe(1);
  });
});

describe('the system prompt: the last-call line', () => {
  it.each([
    ['on', undefined],
    ['off', undefined],
    ['on', 'Not/AZone'],
    ['off', 'Not/AZone'],
  ])('labels %s, zone %s: time passed, no calendar-day word', (labels, zone) => {
    const [line] = lastCallAwareness({ at: MON_6PM, now: TUE_8PM, zone }, undefined, {
      MEMORY_TIME_LABELS: labels,
    });
    expect(line).toBe('Your last call was about a day ago.');
  });

  it.each(['on', 'off'])('control, labels %s: in their zone it is yesterday', (labels) => {
    const [line] = lastCallAwareness({ at: MON_6PM, now: TUE_8PM, zone: EASTERN }, undefined, {
      MEMORY_TIME_LABELS: labels,
    });
    expect(line).toBe('You talked yesterday.');
  });
});

describe('whenSaid past a day', () => {
  it('no zone: the time passed', () => {
    expect(whenSaid(MON_6PM.getTime(), TUE_8PM.getTime())).toBe('about a day ago');
  });

  it('control: in their zone it is yesterday', () => {
    expect(whenSaid(MON_6PM.getTime(), TUE_8PM.getTime(), EASTERN)).toBe('yesterday');
  });
});

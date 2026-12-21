/**
 * agoInWords (#4648): calendar days in the caller's zone, and with no zone only the time passed,
 * never a calendar-day word counted in UTC.
 */
import { describe, expect, it } from 'vitest';

import { agoInWords, calendarDaysSince, daysAgoInWords } from '../calendar-days.js';

const HOUR = 3_600_000;
const DAY_WORD = /today|yesterday|\b\d+ days ago/;
/** 6 pm Monday Eastern, and 8 pm the next evening (a Wednesday in UTC). */
const MON_6PM = Date.parse('2028-03-06T23:00:00Z');
const TUE_8PM = Date.parse('2028-03-08T01:00:00Z');

describe('agoInWords with the caller zone', () => {
  it.each(['America/New_York', 'Asia/Kolkata', 'UTC'])(
    '%s: the calendar-day words, unchanged',
    (zone) => {
      for (const hours of [1, 3, 20, 26, 49, 77, 300, 1000]) {
        const from = TUE_8PM - hours * HOUR;
        expect(agoInWords(from, TUE_8PM, zone)).toBe(
          daysAgoInWords(calendarDaysSince(from, TUE_8PM, zone))
        );
      }
    }
  );

  it('one evening apart in New York is yesterday', () => {
    expect(agoInWords(MON_6PM, TUE_8PM, 'America/New_York')).toBe('yesterday');
  });
});

describe('agoInWords with no zone', () => {
  it.each([undefined, '', 'Not/AZone'])(
    'zone %j: one evening apart is a day, not 2 days',
    (zone) => {
      expect(agoInWords(MON_6PM, TUE_8PM, zone)).toBe('about a day ago');
    }
  );

  it.each([
    [0.5, 'about an hour ago'],
    [1.4, 'about an hour ago'],
    [2, 'about 2 hours ago'],
    [23, 'about 23 hours ago'],
    [24, 'about a day ago'],
    [47, 'about a day ago'],
    [48, 'a few days ago'],
    [6 * 24 + 23, 'a few days ago'],
    [12 * 24, 'about 2 weeks ago'],
    [45 * 24, 'a while ago'],
  ])('%s hours ago: %s', (hours, words) => {
    expect(agoInWords(TUE_8PM - hours * HOUR, TUE_8PM)).toBe(words);
  });

  it('never a calendar-day word, at any hour of the year and any gap up to 60 days', () => {
    for (
      let now = Date.parse('2028-01-01T00:00:00Z');
      now < Date.parse('2029-01-01');
      now += 13 * HOUR
    ) {
      for (let hours = 0; hours <= 60 * 24; hours += 7) {
        expect(
          agoInWords(now - hours * HOUR, now),
          `${new Date(now).toISOString()} -${hours}h`
        ).not.toMatch(DAY_WORD);
      }
    }
  });
});

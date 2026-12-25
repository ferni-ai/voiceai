/**
 * The relationship card's calendar counts with an instant that isn't a time. The day reader used
 * to retry in UTC from its own catch, and UTC can't read NaN either, so it called itself until the
 * stack ran out. It now returns null, once, without looping. Each row is bounded by a short timeout
 * so a loop fails fast instead of holding the run.
 */
import { describe, expect, it } from 'vitest';

import {
  buildRelationship,
  calendarDaysBetween,
  calendarMonthsBetween,
} from '../insights-relationship.js';

const FIRST = Date.UTC(2027, 2, 10, 15, 0);
const LATER = Date.UTC(2027, 9, 2, 15, 0);
// Not times: no zone can read them, and the last is a finite number past the Date range
const NOT_TIMES = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 9e15];
const ZONES = ['UTC', 'America/New_York', undefined, 'Not/AZone'];
const BOUND_MS = 2_000;

describe('calendar counts with an instant that is not a time', () => {
  it(
    'counts days as null, on either side and in every zone, without throwing',
    () => {
      for (const bad of NOT_TIMES) {
        for (const zone of ZONES) {
          expect(calendarDaysBetween(bad, LATER, zone)).toBeNull();
          expect(calendarDaysBetween(FIRST, bad, zone)).toBeNull();
        }
      }
    },
    BOUND_MS
  );

  it(
    'counts months as null, on either side and in every zone, without throwing',
    () => {
      for (const bad of NOT_TIMES) {
        for (const zone of ZONES) {
          expect(calendarMonthsBetween(bad, LATER, zone)).toBeNull();
          expect(calendarMonthsBetween(FIRST, bad, zone)).toBeNull();
        }
      }
    },
    BOUND_MS
  );

  it(
    'still reads an unknown zone as UTC',
    () => {
      // 23:30 UTC on day one, 00:30 UTC on day two: one day in UTC, none in Los Angeles
      const a = Date.UTC(2027, 4, 1, 23, 30);
      const b = Date.UTC(2027, 4, 2, 0, 30);
      expect(calendarDaysBetween(a, b, 'America/Los_Angeles')).toBe(0);
      expect(calendarDaysBetween(a, b, 'UTC')).toBe(1);
      expect(calendarDaysBetween(a, b, 'Not/AZone')).toBe(1);
      expect(calendarMonthsBetween(FIRST, LATER, 'Not/AZone')).toBe(6);
    },
    BOUND_MS
  );

  it(
    'gives no card when now is not a time, even past every milestone',
    () => {
      const profile = { firstContact: FIRST, totalConversations: 150 };
      // Positive control: the same profile with a real now earns the top milestone
      expect(buildRelationship(profile, LATER)?.conversations).toBe(150);
      for (const bad of NOT_TIMES) expect(buildRelationship(profile, bad)).toBeUndefined();
    },
    BOUND_MS
  );
});

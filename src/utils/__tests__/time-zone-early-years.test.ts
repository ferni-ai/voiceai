/**
 * Wall-clock math for years 1-99 (#4739). Date.UTC reads years 0-99 as 1900-1999, so before this
 * fix a year-50 wall time became a 1950 instant, a wall clock in year 50 handed back 1950, and a
 * stored time on 1 Jan of year 100 read as hundreds of thousands of days before "today" on
 * 31 Dec of year 99. Years from 100 on count exactly as before.
 */
import { describe, expect, it } from 'vitest';

import {
  WallClock,
  formatStoredLocalTime,
  wallTimeIn,
  zonedWallTimeToUtc,
  type WallTime,
} from '../time-zone.js';

/** The UTC instant of a wall time in any year, built without Date.UTC. */
function utc(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, 0, 0);
  return d;
}

const ZONES = ['UTC', 'America/New_York', 'Asia/Kolkata', 'Pacific/Kiritimati'];

describe('wall-clock math before year 100', () => {
  it('zonedWallTimeToUtc lands a year-50 wall time in year 50, not 1950', () => {
    const at = zonedWallTimeToUtc({ year: 50, month: 3, day: 1, hour: 12, minute: 0 }, 'UTC');
    expect(at.getTime()).toBe(utc(50, 3, 1, 12).getTime());
  });

  it('a wall time goes to an instant and reads back the same, in every year and zone', () => {
    for (const year of [1, 50, 99, 100, 1000, 2028]) {
      for (const zone of ZONES) {
        const wall: WallTime = { year, month: 7, day: 15, hour: 9, minute: 30 };
        expect(wallTimeIn(zonedWallTimeToUtc(wall, zone), zone), `${year} ${zone}`).toEqual(wall);
      }
    }
  });

  it('a WallClock in year 50 hands back year 50, and names its weekday', () => {
    const at = utc(50, 3, 1, 12); // 1 Mar of year 50 was a Tuesday (proleptic Gregorian); 1 Mar 1950 was a Wednesday
    const clock = new WallClock(at, 'UTC');
    expect(clock.getDay()).toBe(2);
    expect(clock.toDate().getTime()).toBe(at.getTime());
    clock.setDate(clock.getDate() + 1);
    expect(clock.toDate().getTime()).toBe(utc(50, 3, 2, 12).getTime());
  });

  it('formatStoredLocalTime says "tomorrow" across the end of year 99', () => {
    const now = utc(99, 12, 31, 12);
    expect(formatStoredLocalTime(utc(100, 1, 1, 12), 'UTC', now)).toMatch(/^tomorrow, /);
    // Control from year 100 on, unchanged: the same step a later century
    expect(formatStoredLocalTime(utc(1000, 1, 1, 12), 'UTC', utc(999, 12, 31, 12))).toMatch(
      /^tomorrow, /
    );
  });
});

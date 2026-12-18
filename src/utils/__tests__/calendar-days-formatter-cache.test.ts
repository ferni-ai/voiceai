/**
 * The calendar-day counts read the shared per-zone formatter (wallTimeIn) instead of building an
 * en-CA formatter on every call. These rows hold the new answers to what that per-call formatter
 * said: zones with DST, half-hour and 45-minute offsets, a year at 13-hour steps, plus the
 * unknown-zone fallback to UTC and the invalid instants.
 */
import { describe, expect, it } from 'vitest';

import { calendarDaysSince, localDayKey, targetDateAhead } from '../calendar-days.js';

const ZONES = [
  'America/New_York',
  'Europe/London',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'America/St_Johns',
  'Pacific/Kiritimati',
  'UTC',
];
const START = Date.UTC(2028, 0, 1);
const STEPS = Math.ceil((366 * 24) / 13);
const instants = Array.from({ length: STEPS }, (_, i) => new Date(START + i * 13 * 3_600_000));

/**
 * What calendar-days said before: the en-CA formatter it built on every call, with the same
 * options. Kept here per zone only so these rows don't spend the time this change saves.
 */
const oldFormats = new Map<string, Intl.DateTimeFormat>();
function oldDayKey(at: Date, zone: string): string {
  let f = oldFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    oldFormats.set(zone, f);
  }
  return f.format(at);
}

describe('calendar days with the shared per-zone formatter', () => {
  it('names the day the old per-call formatter named, in every zone at every step of a year', () => {
    let checked = 0;
    // Zones interleaved per instant, so a formatter answering for the wrong zone would fail
    for (const at of instants) {
      for (const zone of ZONES) {
        expect(localDayKey(at, zone), `${zone} ${at.toISOString()}`).toBe(oldDayKey(at, zone));
        checked++;
      }
    }
    expect(checked).toBe(ZONES.length * STEPS);
  });

  it('counts the days between the dates the old formatter named, gaps from hours to weeks', () => {
    const DAY = 86_400_000;
    for (const zone of ZONES) {
      for (const now of instants) {
        for (const gapHours of [3, 20, 30, 77, 293, 1080]) {
          const last = new Date(now.getTime() - gapHours * 3_600_000);
          const days = Math.round(
            (Date.parse(`${oldDayKey(now, zone)}T00:00:00Z`) -
              Date.parse(`${oldDayKey(last, zone)}T00:00:00Z`)) /
              DAY
          );
          expect(
            calendarDaysSince(last, now, zone),
            `${zone} ${now.toISOString()} -${gapHours}h`
          ).toBe(days);
        }
      }
    }
  });

  it('counts in UTC for no zone or one the runtime does not know, as before', () => {
    const at = new Date('2028-03-06T23:30:00Z');
    expect(localDayKey(at)).toBe('2028-03-06');
    expect(localDayKey(at, '')).toBe('2028-03-06');
    expect(localDayKey(at, 'Mars/Olympus_Mons')).toBe('2028-03-06');
    expect(localDayKey(at, 'Asia/Kolkata')).toBe('2028-03-07'); // positive control: the zone counts
    const later = new Date('2028-03-08T01:00:00Z');
    expect(calendarDaysSince(at, later, 'Mars/Olympus_Mons')).toBe(2);
    expect(calendarDaysSince(at, later, 'America/New_York')).toBe(1);
  });

  it('leaves an invalid instant uncounted, as before', () => {
    expect(localDayKey(Number.NaN, 'America/New_York')).toBe('');
    expect(localDayKey(9e15, 'America/New_York')).toBe(''); // past the last valid Date
    expect(calendarDaysSince('not a date', new Date(START), 'America/New_York')).toBe(0);
    // A date-only target (midnight UTC) is that calendar day wherever they are
    const now = Date.parse('2028-05-10T02:00:00Z'); // still May 9 in New York
    expect(targetDateAhead(Date.UTC(2028, 4, 9), now, 'America/New_York')).toBe(true);
    expect(targetDateAhead(Date.UTC(2028, 4, 8), now, 'America/New_York')).toBe(false);
  });

  it('counts only four-digit years: two-digit, BC and five-digit years stay uncounted', () => {
    const at = (year: number, month = 6, day = 15, hour = 12): number => {
      const d = new Date(Date.UTC(2000, month - 1, day, hour));
      d.setUTCFullYear(year); // Date.UTC alone would read year 50 as 1950
      return d.getTime();
    };
    for (const zone of [undefined, 'America/New_York', 'Pacific/Kiritimati']) {
      for (const year of [50, 999, -500, -2000, 10000]) {
        expect(localDayKey(at(year), zone), `${year} ${zone}`).toBe('');
        expect(calendarDaysSince(at(year), at(2028), zone), `${year} ${zone}`).toBe(0);
      }
      // Positive control: the first and last four-digit years still count, as the old formatter did
      expect(localDayKey(at(1000), zone)).toBe(oldDayKey(new Date(at(1000)), zone ?? 'UTC'));
      expect(localDayKey(at(9999), zone)).toBe(oldDayKey(new Date(at(9999)), zone ?? 'UTC'));
    }
    // A zone that carries a four-digit UTC year across the edge leaves it uncounted too
    expect(localDayKey(at(1000, 1, 1, 2), 'Pacific/Honolulu')).toBe(''); // 999-12-31 there
    expect(localDayKey(at(9999, 12, 31, 20), 'Pacific/Kiritimati')).toBe(''); // 10000-01-01 there
  });
});

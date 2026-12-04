/**
 * callerHour and the prompt's part of the day read the hour from the shared per-zone formatter
 * (wallTimeIn) instead of building an en-US Intl.DateTimeFormat on every call. These rows hold the
 * new answers to what that per-call formatter said, across DST changes and odd offsets, and that
 * reading the hour builds no formatter once its zone has been seen.
 */
import { describe, expect, it } from 'vitest';

import { callerHour, partOfDay, timeContext } from '../time-context.js';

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
// 37-minute steps over a year: every hour of the day, and both sides of every DST change, in each zone
const STEPS = Math.ceil((366 * 24 * 60) / 37);
const instants = Array.from({ length: STEPS }, (_, i) => new Date(START + i * 37 * 60_000));

/**
 * The hour the old code read: an en-US formatter built per call with these options. Kept here per
 * zone only so these rows don't spend the time this change saves.
 */
const oldFormats = new Map<string, Intl.DateTimeFormat>();
function oldHour(at: Date, zone: string): number {
  let f = oldFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: zone });
    oldFormats.set(zone, f);
  }
  return Number(f.format(at)) % 24;
}

describe('the caller hour from the shared per-zone formatter', () => {
  it('reads the hour the old per-call formatter read, in every zone at every step of a year', () => {
    let checked = 0;
    // Zones interleaved per instant, so a formatter answering for the wrong zone would fail
    for (const at of instants) {
      for (const zone of ZONES) {
        expect(callerHour(at, zone), `${zone} ${at.toISOString()}`).toBe(oldHour(at, zone));
        checked++;
      }
    }
    expect(checked).toBe(ZONES.length * STEPS);
  });

  it("names the caller's part of the day from that hour in the prompt", () => {
    for (const at of instants.filter((_, i) => i % 11 === 0)) {
      for (const zone of ZONES) {
        expect(timeContext(at, zone), `${zone} ${at.toISOString()}`).toContain(
          `: ${partOfDay(oldHour(at, zone))}.\n`
        );
      }
    }
  });

  it('still has no hour for no zone or one the runtime does not know', () => {
    const at = new Date('2028-03-06T23:30:00Z');
    expect(callerHour(at)).toBeNull();
    expect(callerHour(at, '')).toBeNull();
    expect(callerHour(at, 'Mars/Olympus_Mons')).toBeNull();
    expect(callerHour(at, 'Asia/Kolkata')).toBe(5); // positive control: 05:00 on the 7th there
    expect(timeContext(at, 'Mars/Olympus_Mons')).toContain(
      "You don't know the caller's local time"
    );
  });

  it('builds no Intl.DateTimeFormat to read the hour once the zone has been seen', () => {
    const Real = Intl.DateTimeFormat;
    let built = 0;
    const counting = new Proxy(Real, {
      construct(target, args) {
        built++;
        return Reflect.construct(target, args) as object;
      },
      apply(target, self, args) {
        built++;
        return Reflect.apply(target, self, args) as unknown;
      },
    });
    try {
      Intl.DateTimeFormat = counting;
      for (const zone of ZONES) callerHour(instants[0], zone); // first sight of each zone may build one
      // Positive control: a formatter built here is counted
      new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' });
      expect(built).toBeGreaterThan(0);
      built = 0;
      for (const at of instants.slice(0, 200)) for (const zone of ZONES) callerHour(at, zone);
    } finally {
      Intl.DateTimeFormat = Real;
    }
    expect(built).toBe(0);
  });
});

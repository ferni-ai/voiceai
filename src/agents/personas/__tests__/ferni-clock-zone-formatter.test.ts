/**
 * Ferni's own clock (localClock: the hour behind "you're getting sleepy, it's nearly 2am" and the
 * porch-light quiet hours) reads the shared per-zone formatter (wallTimeIn) instead of building an
 * Intl.DateTimeFormat every turn. These rows hold it to what that per-call formatter wrote, that an
 * unknown zone or an invalid date still throws, and that it builds no formatter once the zone has
 * been seen.
 */
import { describe, expect, it } from 'vitest';

import { FERNI_HOME_TZ, localClock } from '../ferni-state.js';

const ZONES = [
  FERNI_HOME_TZ,
  'America/New_York',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  'UTC',
];
const START = Date.UTC(2028, 0, 1);
// 41-minute steps over 2028: every minute value drifts past, every hour, each DST change
const instants = Array.from({ length: 12_900 }, (_, i) => new Date(START + i * 41 * 60_000));

/** What the old code returned: an en-US h23 formatter built per call. */
function oldClock(now: Date, timeZone: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(now);
  const num = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { hour: num('hour') % 24, minute: num('minute') };
}

describe("Ferni's clock from the shared per-zone formatter", () => {
  it('returns what the old per-call formatter did, in every zone across a year', () => {
    let checked = 0;
    // Zones interleaved per instant, so a formatter answering for the wrong zone would fail
    for (const at of instants) {
      for (const zone of ZONES) {
        expect(localClock(at, zone), `${zone} ${at.toISOString()}`).toEqual(oldClock(at, zone));
        checked++;
      }
    }
    expect(checked).toBe(instants.length * ZONES.length);
    // The default zone is still Ferni's home
    expect(localClock(instants[7])).toEqual(oldClock(instants[7], FERNI_HOME_TZ));
  });

  it('still throws for an unknown zone or an invalid date, as before', () => {
    const at = new Date('2028-03-06T08:47:00Z');
    expect(() => oldClock(at, 'Mars/Base')).toThrow(RangeError);
    expect(() => localClock(at, 'Mars/Base')).toThrow(RangeError);
    expect(() => oldClock(new Date(Number.NaN), FERNI_HOME_TZ)).toThrow(RangeError);
    expect(() => localClock(new Date(Number.NaN), FERNI_HOME_TZ)).toThrow(RangeError);
    expect(localClock(at)).toEqual({ hour: 1, minute: 47 }); // positive control: 1:47am in Denver
  });

  it('builds no Intl.DateTimeFormat for the clock once the zone has been seen', () => {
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
      for (const zone of ZONES) localClock(instants[0], zone); // first sight may build one
      // Positive control: a formatter built here is counted
      new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' });
      expect(built).toBeGreaterThan(0);
      built = 0;
      for (const at of instants.slice(0, 200)) for (const zone of ZONES) localClock(at, zone);
    } finally {
      Intl.DateTimeFormat = Real;
    }
    expect(built).toBe(0);
  });
});

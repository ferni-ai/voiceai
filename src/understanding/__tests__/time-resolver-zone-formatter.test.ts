/**
 * The time resolver's localClock ("YYYY-MM-DDTHH:mm", the parser's "today") reads the shared
 * per-zone formatter (wallTimeIn) instead of building an en-CA Intl.DateTimeFormat for every turn
 * reading. These rows hold it to what that per-call formatter wrote, that an unknown zone still
 * leaves the reading unresolved, and that it builds no formatter once the zone has been seen.
 */
import { describe, expect, it } from 'vitest';

import { localClock, resolveTimes } from '../time-resolver.js';
import type { TurnReading } from '../schema.js';

const ZONES = [
  'America/New_York',
  'America/Denver',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  'UTC',
];
const START = Date.UTC(2028, 0, 1);
// 41-minute steps over 2028: every minute value drifts past, every hour, each DST change, Feb 29
const instants = Array.from({ length: 12_900 }, (_, i) => new Date(START + i * 41 * 60_000));

/** What the old code wrote: an en-CA formatter built per call. */
function oldClock(at: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const said = (text: string): TurnReading =>
  ({
    time_expressions: [{ text, relation: 'future' }],
  }) as unknown as TurnReading;

describe("the time resolver's local clock from the shared per-zone formatter", () => {
  it('writes what the old per-call formatter wrote, in every zone across a year', () => {
    let checked = 0;
    // Zones interleaved per instant, so a formatter answering for the wrong zone would fail
    for (const at of instants) {
      for (const zone of ZONES) {
        expect(localClock(at, zone), `${zone} ${at.toISOString()}`).toBe(oldClock(at, zone));
        checked++;
      }
    }
    expect(checked).toBe(instants.length * ZONES.length);
  });

  it('still throws for an unknown zone or an invalid date, so the reading stays unresolved', () => {
    const at = new Date('2028-03-06T23:30:00Z');
    expect(() => localClock(at, 'Mars/Base')).toThrow(RangeError);
    expect(() => localClock(new Date(Number.NaN), 'UTC')).toThrow(RangeError);
    expect(resolveTimes(said('tomorrow'), at, 'Mars/Base').resolved).toBe(0);
    expect(localClock(at, 'Asia/Kolkata')).toBe('2028-03-07T05:00'); // positive control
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

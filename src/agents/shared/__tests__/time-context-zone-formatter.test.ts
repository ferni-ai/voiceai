/**
 * callerHour and the prompt's part of the day read the hour from the shared per-zone formatter
 * (wallTimeIn) instead of building an en-US Intl.DateTimeFormat on every call. These rows hold the
 * new answers to what that per-call formatter said, across DST changes and odd offsets, and that
 * reading the hour builds no formatter once its zone has been seen.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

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

/**
 * The prompt's date and time text, read from formatInZone's per-zone formatters. A toLocale*String
 * call with options builds a new ICU formatter every time, outside the JS heap: one oracle test file
 * built 50,579 of them and peaked at 661 MB. The text must stay what those calls wrote.
 */
describe("the prompt's date and time text from the shared per-zone formatters", () => {
  const DATE = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' } as const;
  const TIME = { hour: 'numeric', minute: '2-digit', hour12: true } as const;
  const oldText = new Map<string, Intl.DateTimeFormat>();
  /** What the old toLocale*String call wrote; one formatter per zone here, so the rows stay cheap. */
  function old(at: Date, zone: string, kind: 'date' | 'time'): string {
    const key = `${kind}|${zone}`;
    let f = oldText.get(key);
    if (!f) {
      f = new Intl.DateTimeFormat('en-US', { ...(kind === 'date' ? DATE : TIME), timeZone: zone });
      oldText.set(key, f);
    }
    return f.format(at);
  }

  afterEach(() => vi.restoreAllMocks());

  it('writes the date and time the old toLocale calls wrote, in every zone across a year', () => {
    // The oracle above matches the literal old calls (checked on a sample, so it can stand for them)
    for (const at of instants.slice(0, 40)) {
      for (const zone of ZONES) {
        expect(old(at, zone, 'date')).toBe(
          at.toLocaleDateString('en-US', { ...DATE, timeZone: zone })
        );
        expect(old(at, zone, 'time')).toBe(
          at.toLocaleTimeString('en-US', { ...TIME, timeZone: zone })
        );
      }
    }
    let checked = 0;
    for (const at of instants.filter((_, i) => i % 7 === 0)) {
      for (const zone of ZONES) {
        const line = `For the caller it's ${old(at, zone, 'date')}, ${old(at, zone, 'time')}: `;
        expect(timeContext(at, zone), `${zone} ${at.toISOString()}`).toContain(line);
        checked++;
      }
    }
    expect(checked).toBe(ZONES.length * Math.ceil(STEPS / 7));
  });

  it('writes the UTC date the old call wrote when the zone is unknown', () => {
    for (const at of instants.filter((_, i) => i % 97 === 0)) {
      const date = at.toLocaleDateString('en-US', { ...DATE, timeZone: 'UTC' });
      expect(timeContext(at, 'Mars/Olympus_Mons')).toContain(`Today is ${date} (UTC).`);
      expect(timeContext(at)).toContain(`Today is ${date} (UTC).`);
    }
  });

  it('calls no toLocale*String, so it builds no hidden formatter per prompt', () => {
    const spies = (['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const).map(
      (m) => vi.spyOn(Date.prototype, m)
    );
    const calls = (): number => spies.reduce((n, s) => n + s.mock.calls.length, 0);
    new Date(0).toLocaleDateString('en-US', { timeZone: 'UTC' }); // positive control: counted
    expect(calls()).toBe(1);
    for (const at of instants.slice(0, 50)) {
      for (const zone of ZONES) timeContext(at, zone);
      timeContext(at, 'Mars/Olympus_Mons');
      timeContext(at);
    }
    expect(calls()).toBe(1);
  });
});

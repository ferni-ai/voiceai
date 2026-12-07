/**
 * Ferni's clock line, the caller's clock line and each turn's "Right now" line spell the day and
 * time out from formatters kept per zone and option set (formatInZone) instead of building an
 * en-US Intl.DateTimeFormat for every piece. These rows hold formatInZone to what a formatter
 * built per call writes, the lines to the same words, and that writing builds no formatter once a
 * zone and option set have been seen.
 */
import { describe, expect, it, vi } from 'vitest';

import { formatInZone } from '../../../utils/time-zone.js';
import { FERNI_HOME_TIME_ZONE, ferniClockLine, localClockContext } from '../local-clock.js';
import { rightNowLine, unknownZoneLine } from '../world-now.js';

const ZONES = [
  'America/Denver',
  'America/New_York',
  'America/Phoenix',
  'Europe/London',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'Pacific/Kiritimati',
  'Pacific/Honolulu',
];
// The option sets local-clock.ts and world-now.ts write with
const OPTION_SETS: Intl.DateTimeFormatOptions[] = [
  { weekday: 'long' },
  { month: 'long', day: 'numeric', year: 'numeric' },
  { hour: 'numeric', minute: '2-digit', hour12: true },
  { weekday: 'long', month: 'short', day: 'numeric' },
  { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' },
  { hour: 'numeric', minute: '2-digit' },
  { year: 'numeric', month: 'numeric', day: 'numeric' },
];
const START = Date.UTC(2028, 0, 1);
// 5 h 13 min steps over a year: every hour of the day drifts past, and both sides of each DST change
const instants = Array.from({ length: 1700 }, (_, i) => new Date(START + i * 313 * 60_000));

/** What the old code wrote: an en-US formatter built for this one call. */
function fresh(at: Date, zone: string, o: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-US', { ...o, timeZone: zone }).format(at);
}

describe('day and time words from formatters kept per zone and option set', () => {
  it('writes what a formatter built per call writes, for every zone and option set', () => {
    let checked = 0;
    // Zones and option sets interleaved per instant, so a formatter kept under the wrong key fails
    for (const at of instants.filter((_, i) => i % 3 === 0)) {
      for (const zone of ZONES) {
        for (const o of OPTION_SETS) {
          expect(
            formatInZone(at, zone, o),
            `${zone} ${JSON.stringify(o)} ${at.toISOString()}`
          ).toBe(fresh(at, zone, o));
          checked++;
        }
      }
    }
    expect(checked).toBe(Math.ceil(instants.length / 3) * ZONES.length * OPTION_SETS.length);
  });

  it("puts the same words in Ferni's clock line, the caller's clock line and the Right now line", () => {
    for (const at of instants.filter((_, i) => i % 7 === 0)) {
      const home = (o: Intl.DateTimeFormatOptions): string => fresh(at, FERNI_HOME_TIME_ZONE, o);
      const mine = `For you it's ${home(OPTION_SETS[0])}, ${home(OPTION_SETS[1])}, ${home(OPTION_SETS[2])} mountain time`;
      expect(ferniClockLine(at)).toContain(mine);
      for (const zone of ZONES) {
        const theirs = `For the caller it's ${fresh(at, zone, OPTION_SETS[0])}, ${fresh(at, zone, OPTION_SETS[2])}:`;
        expect(localClockContext(at, zone), `${zone} ${at.toISOString()}`).toContain(theirs);
        const line = rightNowLine({ now: at, callerZone: zone, ferniClock: true, hourSaid: false });
        expect(line, `${zone} ${at.toISOString()}`).toContain(
          `Right now for the caller: ${fresh(at, zone, OPTION_SETS[3])}, ${fresh(at, zone, OPTION_SETS[4])}, `
        );
        expect(line).toContain(`For you: ${home(OPTION_SETS[5])} mountain.`);
      }
    }
  });

  it('still throws for a zone the runtime does not know, every time', () => {
    const at = instants[0];
    expect(() => formatInZone(at, 'Mars/Olympus_Mons', OPTION_SETS[0])).toThrow(RangeError);
    // Nothing was kept for it, so the second call throws too
    expect(() => formatInZone(at, 'Mars/Olympus_Mons', OPTION_SETS[0])).toThrow(RangeError);
    expect(formatInZone(at, 'Asia/Kolkata', OPTION_SETS[0])).toBe('Saturday'); // positive control
  });

  it('leaves the shared text cache one key short of its bound, for the next row', async () => {
    // The next row must not depend on what rows before it put in the cache. This row leaves it at
    // 1,999 keys, so the next row's own first-sight keys would pass 2,000 and start the cache over
    // if it read this copy of the module instead of loading a fresh one.
    vi.resetModules();
    const { formatInZone: format } = await import('../../../utils/time-zone.js');
    const Real = Intl.DateTimeFormat;
    let built = 0;
    const counting = new Proxy(Real, {
      construct(target, args) {
        built++;
        return Reflect.construct(target, args) as object;
      },
    });
    try {
      Intl.DateTimeFormat = counting;
      for (let i = 1; i <= 1999; i++) {
        const options: Record<string, unknown> = { weekday: 'long', [`filler${i}`]: 1 };
        format(instants[0], 'UTC', options as Intl.DateTimeFormatOptions);
      }
    } finally {
      Intl.DateTimeFormat = Real;
    }
    expect(built).toBe(1999); // a fresh copy: one formatter per key, none started over
  });

  it('builds no Intl.DateTimeFormat to write a day or time once its zone and options were seen', async () => {
    // A fresh copy of the module (and of the line that reads it), so the count does not depend on
    // what earlier rows left in the cache
    vi.resetModules();
    const { formatInZone } = await import('../../../utils/time-zone.js');
    const { unknownZoneLine } = await import('../world-now.js');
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
      // First sight of each zone and option set may build one
      for (const zone of ZONES) for (const o of OPTION_SETS) formatInZone(instants[0], zone, o);
      unknownZoneLine(instants[0]);
      // Positive control: a formatter built here is counted
      new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' });
      expect(built).toBeGreaterThan(0);
      built = 0;
      for (const at of instants.slice(0, 100)) {
        for (const zone of ZONES) for (const o of OPTION_SETS) formatInZone(at, zone, o);
        unknownZoneLine(at);
      }
    } finally {
      Intl.DateTimeFormat = Real;
    }
    expect(built).toBe(0);
  });

  it('keeps exactly 2,000 formatters: the 2,001st zone and option set starts over', async () => {
    // A fresh copy of the module, so the cache starts empty and every count below is exact
    vi.resetModules();
    const { formatInZone: format } = await import('../../../utils/time-zone.js');
    const at = new Date('2028-03-06T23:30:00Z'); // already Tuesday in Kiritimati
    const weekday = { weekday: 'long' } as const;
    // An option Intl ignores still makes a new key
    const unused = (i: number): Intl.DateTimeFormatOptions => {
      const options: Record<string, unknown> = { ...weekday, [`unused${i}`]: 1 };
      return options as Intl.DateTimeFormatOptions;
    };
    const Real = Intl.DateTimeFormat;
    let built = 0;
    const counting = new Proxy(Real, {
      construct(target, args) {
        built++;
        return Reflect.construct(target, args) as object;
      },
    });
    try {
      Intl.DateTimeFormat = counting;
      expect(format(at, 'Pacific/Kiritimati', weekday)).toBe('Tuesday'); // key 1
      for (let i = 1; i <= 1999; i++) format(at, 'UTC', unused(i)); // keys 2-2,000
      expect(built).toBe(2000); // one formatter per key, all kept
      built = 0;
      expect(format(at, 'Pacific/Kiritimati', weekday)).toBe('Tuesday');
      expect(built).toBe(0); // 2,000 keys held: Kiritimati is still kept
      format(at, 'UTC', unused(2000)); // key 2,001 starts over
      built = 0;
      expect(format(at, 'Pacific/Kiritimati', weekday)).toBe('Tuesday');
      expect(built).toBe(1); // so Kiritimati is built again, once
      built = 0;
      format(at, 'Pacific/Kiritimati', weekday);
      expect(built).toBe(0); // and kept again
    } finally {
      Intl.DateTimeFormat = Real;
      vi.resetModules();
    }
  });

  it('keeps exactly 500 wall-clock formatters: the 501st zone key starts over', async () => {
    // A fresh copy of the module, so the cache starts empty and every count below is exact
    vi.resetModules();
    const { wallTimeIn: wall } = await import('../../../utils/time-zone.js');
    const at = new Date('2028-03-06T23:30:00Z'); // 13:30 on Mar 7 in Kiritimati, 15:30 on Mar 6 in LA
    const kiritimati = { year: 2028, month: 3, day: 7, hour: 13, minute: 30 };
    const la = { year: 2028, month: 3, day: 6, hour: 15, minute: 30 };
    // Intl takes a zone in any letter case, and each spelling is a new key
    const letters = 'America/Los_Angeles';
    const spelling = (i: number): string => {
      let bit = 0;
      return [...letters]
        .map((c) => (/[a-z]/i.test(c) ? ((i >> bit++) & 1 ? c.toUpperCase() : c.toLowerCase()) : c))
        .join('');
    };
    const Real = Intl.DateTimeFormat;
    let built = 0;
    const counting = new Proxy(Real, {
      construct(target, args) {
        built++;
        return Reflect.construct(target, args) as object;
      },
    });
    try {
      Intl.DateTimeFormat = counting;
      expect(wall(at, 'Pacific/Kiritimati')).toEqual(kiritimati); // key 1
      for (let i = 1; i <= 499; i++) expect(wall(at, spelling(i))).toEqual(la); // keys 2-500
      expect(built).toBe(500); // one formatter per key, all kept
      built = 0;
      expect(wall(at, 'Pacific/Kiritimati')).toEqual(kiritimati);
      expect(built).toBe(0); // 500 keys held: Kiritimati is still kept
      expect(wall(at, spelling(500))).toEqual(la); // key 501 starts over
      built = 0;
      expect(wall(at, 'Pacific/Kiritimati')).toEqual(kiritimati);
      expect(built).toBe(1); // so Kiritimati is built again, once
      built = 0;
      wall(at, 'Pacific/Kiritimati');
      expect(built).toBe(0); // and kept again
    } finally {
      Intl.DateTimeFormat = Real;
      vi.resetModules();
    }
  });
});

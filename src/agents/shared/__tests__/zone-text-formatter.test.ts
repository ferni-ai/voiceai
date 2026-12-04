/**
 * Ferni's clock line, the caller's clock line and each turn's "Right now" line spell the day and
 * time out from formatters kept per zone and option set (formatInZone) instead of building an
 * en-US Intl.DateTimeFormat for every piece. These rows hold formatInZone to what a formatter
 * built per call writes, the lines to the same words, and that writing builds no formatter once a
 * zone and option set have been seen.
 */
import { describe, expect, it } from 'vitest';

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

  it('builds no Intl.DateTimeFormat to write a day or time once its zone and options were seen', () => {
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
});

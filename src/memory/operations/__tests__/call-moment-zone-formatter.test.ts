/**
 * callMomentLine reads the caller's clock from the shared per-zone formatter (wallTimeIn) and
 * counts the next seven days in UTC arithmetic, instead of building ten Intl.DateTimeFormat
 * objects per line. These rows hold the line to what the old per-call formatters wrote, and that
 * writing it builds no formatter once the zone has been seen.
 */
import { describe, expect, it } from 'vitest';

import { callMomentLine } from '../call-moment.js';

const ZONES = [
  'America/New_York',
  'America/Denver',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  'UTC',
  undefined,
  '',
  'Not/AZone',
];
const START = Date.UTC(2028, 0, 1);
const MINUTE = 60_000;
// 23 h 17 min steps over 2028 (every hour of the day drifts past, Feb 29 and the new year), plus
// both sides of every DST change in these zones, so the row stays well inside CI's time limit
const steps = Array.from({ length: 378 }, (_, i) => START + i * 1397 * MINUTE);

/** The instants in 2028 at which a zone's UTC offset changes, found hour by hour. */
function offsetChanges(zone: string): number[] {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' });
  const hourAt = (t: number): number => Number(f.format(t)) % 24;
  const offset = (t: number): number => (hourAt(t) - new Date(t).getUTCHours() + 24) % 24;
  const changes: number[] = [];
  for (let t = START; t < Date.UTC(2029, 0, 1); t += 60 * MINUTE) {
    if (offset(t) !== offset(t + 60 * MINUTE)) changes.push(t + 60 * MINUTE);
  }
  return changes;
}
const edges = ZONES.filter((z): z is string => !!z && z !== 'Not/AZone')
  .flatMap(offsetChanges)
  .flatMap((t) => [t - 61 * MINUTE, t - MINUTE, t + MINUTE, t + 61 * MINUTE]);
const instants = [...steps, ...edges].map((t) => new Date(t));

/** The line as the old code wrote it: a new Intl.DateTimeFormat for every piece. */
function oldLine(at: Date, timeZone?: string): string {
  let zone: string | undefined;
  try {
    if (timeZone) {
      new Intl.DateTimeFormat('en-US', { timeZone });
      zone = timeZone;
    }
  } catch {
    zone = undefined;
  }
  const localDay = (d: Date, tz: string): { ymd: string; weekday: string } => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'long',
    }).formatToParts(d);
    const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
    return { ymd: `${get('year')}-${get('month')}-${get('day')}`, weekday: get('weekday') };
  };
  const hhmm = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone ?? 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
  const hour = Number(hhmm.slice(0, 2));
  const part =
    hour >= 5 && hour < 12
      ? 'in the morning'
      : hour >= 12 && hour < 17
        ? 'in the afternoon'
        : hour >= 17 && hour < 22
          ? 'in the evening'
          : 'at night';
  const today = localDay(at, zone ?? 'UTC');
  const ahead = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${today.ymd}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i + 1);
    const next = localDay(d, 'UTC');
    return `${i === 0 ? 'tomorrow' : next.weekday} ${next.ymd}`;
  });
  return (
    `This call took place on ${today.weekday}, ${today.ymd}, ${part} ` +
    `(${hhmm} ${zone ?? 'UTC, caller time zone unknown'}). Use that local time of day; ` +
    `never describe the call's time in UTC. ` +
    `Write every plan, event or time reference as an absolute date (YYYY-MM-DD), never as "tomorrow", ` +
    `"next week" or a bare weekday. Next seven days: ${ahead.join(', ')}.`
  );
}

describe('the call-moment line from the shared per-zone formatter', () => {
  it('writes the line the old per-call formatters wrote, in every zone across a year', () => {
    let checked = 0;
    // Zones interleaved per instant, so a formatter answering for the wrong zone would fail
    for (const at of instants) {
      for (const zone of ZONES) {
        expect(callMomentLine(at, zone), `${String(zone)} ${at.toISOString()}`).toBe(
          oldLine(at, zone)
        );
        checked++;
      }
    }
    expect(checked).toBe(instants.length * ZONES.length);
    // Positive control: the DST changes were found (two a year in New York, Denver, Lord Howe and
    // Chatham), so the edges are really in the sweep
    expect(edges.length).toBe(4 * 2 * 4);
  });

  it('crosses Feb 29 and the new year the way the old line did', () => {
    // 23:30 in New York on Feb 28 2028: tomorrow is the 29th; Kiritimati is already on the 29th
    const leap = new Date('2028-02-29T04:30:00Z');
    expect(callMomentLine(leap, 'America/New_York')).toContain(
      'tomorrow 2028-02-29, Wednesday 2028-03-01'
    );
    expect(callMomentLine(leap, 'Pacific/Kiritimati')).toContain(
      'Tuesday, 2028-02-29, in the evening'
    );
    const yearEnd = new Date('2028-12-31T12:00:00Z');
    expect(callMomentLine(yearEnd, 'Pacific/Kiritimati')).toContain(
      'on Monday, 2029-01-01, at night'
    );
    for (const at of [leap, yearEnd]) {
      for (const zone of ZONES) expect(callMomentLine(at, zone)).toBe(oldLine(at, zone));
    }
  });

  it('still throws for an invalid date, as the old formatters did', () => {
    expect(() => oldLine(new Date(Number.NaN), 'Asia/Kolkata')).toThrow(RangeError);
    expect(() => callMomentLine(new Date(Number.NaN), 'Asia/Kolkata')).toThrow(RangeError);
  });

  it('throws for a BC instant instead of writing it as an AD date', () => {
    const bc = new Date(Date.UTC(2000, 11, 31, 12));
    bc.setUTCFullYear(-1200); // 1201 BC: the old formatter wrote "1201-12-31", an AD date
    expect(oldLine(bc, 'America/Denver')).toContain('1201-12-31');
    for (const zone of ['Asia/Kolkata', 'America/Denver', undefined]) {
      expect(() => callMomentLine(bc, zone), String(zone)).toThrow(RangeError);
    }
  });

  it('still throws for a year outside 1000-9999, never writing NaN dates', () => {
    const yearAt = (year: number): Date => {
      const d = new Date(Date.UTC(2000, 5, 15, 12));
      d.setUTCFullYear(year);
      return d;
    };
    const far = [yearAt(50), yearAt(999), yearAt(-500), yearAt(10_000)];
    far.push(new Date(8.64e15), new Date(-8.64e15));
    for (const at of far) {
      for (const zone of ['Asia/Kolkata', 'America/Denver', undefined]) {
        const where = `${String(zone)} ${at.getUTCFullYear()}`;
        expect(() => oldLine(at, zone), where).toThrow(RangeError);
        expect(() => callMomentLine(at, zone), where).toThrow(RangeError);
      }
    }
    // Positive control: the edges of 1000-9999 still write the old line
    for (const at of [yearAt(1000), yearAt(9999)]) {
      for (const zone of ZONES) expect(callMomentLine(at, zone)).toBe(oldLine(at, zone));
    }
  });

  it('builds no Intl.DateTimeFormat once the zone has been seen', () => {
    const known = ZONES.filter((z) => z && z !== 'Not/AZone');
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
      // First sight of each zone may build one. An unknown zone tries again on every line,
      // because only valid zones are kept, so it is left out of the count.
      for (const zone of [...known, undefined]) callMomentLine(instants[0], zone);
      // Positive control: a formatter built here is counted
      new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' });
      expect(built).toBeGreaterThan(0);
      built = 0;
      for (const at of instants.slice(0, 100)) {
        for (const zone of [...known, undefined]) callMomentLine(at, zone);
      }
    } finally {
      Intl.DateTimeFormat = Real;
    }
    expect(built).toBe(0);
  });
});

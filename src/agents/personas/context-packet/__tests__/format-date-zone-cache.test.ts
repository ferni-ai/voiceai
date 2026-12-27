/**
 * formatDate (the "on Oct 10" in a memory's label) runs once per remembered fact on every turn.
 * It now writes from the per-zone formatter cache (formatInZone) instead of toLocale*String, which
 * built three new formatters each call (#4798). Its output must not change by one byte: every row
 * compares it with main's toLocale code, kept here as the reference, across zones with odd offsets
 * and DST rules, both sides of DST changes, and the year boundary.
 */
import { describe, expect, it } from 'vitest';

import { formatDate } from '../context-packet.js';

/** main's formatDate before the cache, verbatim: the reference every row is compared with. */
function mainFormatDate(iso: string | undefined, now: number, timeZone = 'UTC'): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const sameYear =
    new Date(t).toLocaleString('en-US', { year: 'numeric', timeZone }) ===
    new Date(now).toLocaleString('en-US', { year: 'numeric', timeZone });
  return new Date(t).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone,
  });
}

const ZONES = [
  'UTC',
  'America/New_York',
  'Europe/London',
  'Europe/Dublin', // winter time is its DST in the zone data
  'Australia/Lord_Howe', // a 30-minute DST change
  'Pacific/Chatham', // UTC+12:45 / +13:45
  'America/St_Johns', // UTC-3:30 / -2:30
  'Asia/Kolkata', // UTC+5:30, no DST
  'Pacific/Kiritimati', // UTC+14: a day ahead of most of the world
  'America/Phoenix', // no DST
];
const SAID = [
  // US DST, on and off
  '2026-03-08T06:59:59Z', '2026-03-08T07:00:00Z', '2026-11-01T05:30:00Z', '2026-11-01T06:00:00Z',
  // EU DST, on and off
  '2026-03-29T00:59:59Z', '2026-03-29T01:00:00Z', '2026-10-25T00:30:00Z', '2026-10-25T01:00:00Z',
  // Lord Howe's half-hour changes
  '2026-04-04T14:59:00Z', '2026-04-04T15:00:00Z', '2026-10-03T15:30:00Z',
  // the year boundary, from both sides
  '2025-12-31T10:00:00Z', '2026-01-01T09:00:00Z', '2026-12-31T23:30:00Z', '2027-01-01T00:30:00Z',
  // other spellings Date.parse reads
  '2026-07-04', '2026-07-04T12:00:00-07:00', 'Oct 10, 2026',
]; // prettier-ignore
const MIDYEAR = Date.parse('2026-06-15T12:00:00Z');
const YEAR_END = Date.parse('2026-12-31T23:59:00Z');
const NOWS = [MIDYEAR, YEAR_END, Date.parse('2027-01-01T00:00:00Z')];

describe('formatDate from the zone cache matches main byte for byte', () => {
  it.each(ZONES)('in %s, for every instant and now', (zone) => {
    const head = SAID.flatMap((iso) => NOWS.map((now) => formatDate(iso, now, zone)));
    const main = SAID.flatMap((iso) => NOWS.map((now) => mainFormatDate(iso, now, zone)));

    expect(head).toEqual(main);
    // Both branches ran: dates this year (no year) and dates another year (with it).
    expect(head.some((d) => /\d{4}$/.test(d ?? ''))).toBe(true);
    expect(head.some((d) => d !== null && !/\d{4}$/.test(d))).toBe(true);
  });

  it('with no zone it is UTC, as on main', () => {
    const now = YEAR_END;
    expect(SAID.map((iso) => formatDate(iso, now))).toEqual(
      SAID.map((iso) => mainFormatDate(iso, now))
    );
  });

  it('a now outside the Date range reads as another year, as on main, instead of throwing', () => {
    for (const now of [Number.NaN, 1e20]) {
      for (const zone of ['UTC', 'Asia/Kolkata']) {
        expect(formatDate('2026-10-10T12:00:00Z', now, zone)).toBe(
          mainFormatDate('2026-10-10T12:00:00Z', now, zone)
        );
      }
    }
    expect(formatDate('2026-10-10T12:00:00Z', Number.NaN)).toBe('Oct 10, 2026');
  });

  it('no date, or one Date.parse cannot read, is null, as on main', () => {
    for (const iso of [undefined, '', 'next tuesday']) {
      expect(formatDate(iso, MIDYEAR, 'Asia/Kolkata')).toBeNull();
      expect(mainFormatDate(iso, MIDYEAR, 'Asia/Kolkata')).toBeNull();
    }
  });

  it('a zone the runtime does not know throws a RangeError, as on main', () => {
    expect(() => mainFormatDate('2026-10-10T12:00:00Z', MIDYEAR, 'Mars/Olympus')).toThrow(
      RangeError
    );
    expect(() => formatDate('2026-10-10T12:00:00Z', MIDYEAR, 'Mars/Olympus')).toThrow(RangeError);
  });
});

/**
 * package-dates (#4712): the zone a package tool tells dates in, and the date it writes.
 *
 * With PACKAGE_ETA_CALLER_ZONE on, a date is the caller's (runContextTimeZone); off, or with no
 * valid zone, it is the host's, written exactly as the tools wrote it before the helper.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { packageDate, packageDateZone, type PackageDateStyle } from '../package-dates.js';

/** 11:00 UTC on Tuesday 20 October: already Wednesday the 21st east of the date line. */
const AT = new Date('2026-10-20T11:00:00Z');
const HOSTS = ['UTC', 'Pacific/Auckland'];

const ctxIn = (callerTimezone?: string) => ({ userData: { userId: 'u-dates', callerTimezone } });

/** The options each style replaced in packages.ts, copied from main before the helper. */
const BEFORE: Record<PackageDateStyle, Intl.DateTimeFormatOptions> = {
  long: { weekday: 'long', month: 'long', day: 'numeric' },
  short: { weekday: 'short', month: 'short', day: 'numeric' },
  day: { month: 'short', day: 'numeric' },
  at: { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' },
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('package dates with PACKAGE_ETA_CALLER_ZONE on', () => {
  it('gives each caller their own date across the date line, on any host', () => {
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
      const east = packageDateZone(ctxIn('Pacific/Kiritimati'));
      const west = packageDateZone(ctxIn('Pacific/Pago_Pago'));
      expect(east).toBe('Pacific/Kiritimati');
      expect(west).toBe('Pacific/Pago_Pago');
      expect(packageDate(AT, 'long', east)).toBe('Wednesday, October 21');
      expect(packageDate(AT, 'long', west)).toBe('Tuesday, October 20');
      expect(packageDate(AT, 'short', east)).toBe('Wed, Oct 21');
      expect(packageDate(AT, 'day', west)).toBe('Oct 20');
      expect(packageDate(AT, 'at', east)).toContain('1:00');
      expect(packageDate(AT, 'at', west)).toContain('12:00');
    }
  });

  it("follows the caller's offset across the end of daylight time, not one fixed offset", () => {
    // New York leaves daylight time at 06:00 UTC on Sunday 1 November 2026. 04:30 UTC that day is
    // 00:30 Sunday (still -04:00); a winter offset would make it Saturday. 04:30 UTC the next day
    // is 23:30 Sunday (now -05:00); a summer offset would make it Monday.
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
      const zone = packageDateZone(ctxIn('America/New_York'));
      expect(packageDate(new Date('2026-11-01T04:30:00Z'), 'long', zone)).toBe(
        'Sunday, November 1'
      );
      expect(packageDate(new Date('2026-11-02T04:30:00Z'), 'long', zone)).toBe(
        'Sunday, November 1'
      );
    }
  });

  it('falls back to the host zone for an unknown zone or none, without throwing', () => {
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'on');
      for (const ctx of [ctxIn('Mars/Olympus_Mons'), ctxIn(''), ctxIn(undefined), undefined]) {
        const zone = packageDateZone(ctx);
        expect(zone).toBeUndefined();
        expect(packageDate(AT, 'long', zone)).toBe(AT.toLocaleDateString('en-US', BEFORE.long));
      }
    }
  });
});

describe('package dates with PACKAGE_ETA_CALLER_ZONE off', () => {
  it('reads no caller zone and writes the same string as before the helper, in every style', () => {
    for (const host of HOSTS) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', 'off');
      const zone = packageDateZone(ctxIn('Pacific/Kiritimati'));
      expect(zone).toBeUndefined();
      for (const style of Object.keys(BEFORE) as PackageDateStyle[]) {
        expect(packageDate(AT, style, zone)).toBe(AT.toLocaleDateString('en-US', BEFORE[style]));
      }
    }
    // The host zone really is in use: Auckland is already on the 21st, UTC still on the 20th.
    vi.stubEnv('TZ', 'Pacific/Auckland');
    expect(packageDate(AT, 'long')).toBe('Wednesday, October 21');
    vi.stubEnv('TZ', 'UTC');
    expect(packageDate(AT, 'long')).toBe('Tuesday, October 20');
  });

  it('is off when the flag is unset', () => {
    vi.stubEnv('PACKAGE_ETA_CALLER_ZONE', '');
    expect(packageDateZone(ctxIn('Pacific/Kiritimati'))).toBeUndefined();
  });
});

/**
 * How the package tools write a date for the caller (#4712), and which of the caller's days an
 * ETA falls on (#4727). With PACKAGE_ETA_CALLER_ZONE on, in the caller's zone
 * (runContextTimeZone); off, or with no zone known, in the host's, as before.
 *
 * @module tools/domains/home/package-dates
 */

import { flagOn } from '../../../config/env-flag.js';
import { runContextTimeZone } from '../../../utils/caller-time-zone.js';
import { isValidTimeZone, wallTimeIn, type WallTime } from '../../../utils/time-zone.js';

const STYLES = {
  /** "Tuesday, October 20" */
  long: { weekday: 'long', month: 'long', day: 'numeric' },
  /** "Tue, Oct 20" */
  short: { weekday: 'short', month: 'short', day: 'numeric' },
  /** "Oct 20" */
  day: { month: 'short', day: 'numeric' },
  /** "Tuesday, October 20, 3:05 PM" */
  at: { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type PackageDateStyle = keyof typeof STYLES;

/** The zone a tool call tells dates in: undefined means the host's. */
export function packageDateZone(ctx: unknown): string | undefined {
  return flagOn('PACKAGE_ETA_CALLER_ZONE') ? runContextTimeZone(ctx) : undefined;
}

/** `date` in `style`, in `timeZone` (undefined: the host's zone). */
export function packageDate(date: Date, style: PackageDateStyle, timeZone?: string): string {
  return date.toLocaleDateString('en-US', { ...STYLES[style], timeZone });
}

/** Where a delivery estimate goes in "Delivery Expectations". */
export type PackageDay = 'today' | 'tomorrow' | 'later';

/**
 * Whether `eta` is today, tomorrow or later for the caller at `now`: calendar days in `timeZone`
 * (DST and the date line included). With no valid zone, midnights on the host's clock, exactly
 * as the tool grouped before the helper.
 */
export function packageDay(eta: Date, now: Date, timeZone?: string): PackageDay {
  if (!isValidTimeZone(timeZone)) return hostPackageDay(eta, now);
  if (!Number.isFinite(eta.getTime()) || !Number.isFinite(now.getTime())) return 'later';
  const ahead = dayCount(wallTimeIn(eta, timeZone)) - dayCount(wallTimeIn(now, timeZone));
  return ahead === 0 ? 'today' : ahead === 1 ? 'tomorrow' : 'later';
}

/** A wall time's calendar day as a whole day count, so two days subtract to the days between. */
function dayCount({ year, month, day }: WallTime): number {
  return Math.round(new Date(0).setUTCFullYear(year, month - 1, day) / 86_400_000);
}

/** The grouping from before #4727: the ETA's and today's midnights on the host's clock. */
function hostPackageDay(eta: Date, now: Date): PackageDay {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const exp = new Date(eta);
  exp.setHours(0, 0, 0, 0);
  if (exp.getTime() === today.getTime()) return 'today';
  return exp.getTime() === tomorrow.getTime() ? 'tomorrow' : 'later';
}

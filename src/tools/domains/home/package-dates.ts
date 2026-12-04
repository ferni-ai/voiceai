/**
 * How the package tools write a date for the caller (#4712). With PACKAGE_ETA_CALLER_ZONE on, in
 * the caller's zone (runContextTimeZone); off, or with no zone known, in the host's, as before.
 *
 * @module tools/domains/home/package-dates
 */

import { flagOn } from '../../../config/env-flag.js';
import { runContextTimeZone } from '../../../utils/caller-time-zone.js';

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

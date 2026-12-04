/**
 * Calendar days between two instants in the user's zone.
 *
 * "Yesterday" in a prompt used to mean "24 to 48 hours ago": a call at 11pm and
 * one at 9am the next day were "earlier today", and a call at 9am two days ago
 * could be "yesterday". These count calendar days where the user lives.
 *
 * @module utils/calendar-days
 */

import { isValidTimeZone, wallTimeIn } from './time-zone.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Midnight UTC of the calendar date `ms` falls on in `timeZone` (UTC for none or unknown). */
function calendarDateUtc(ms: number, timeZone?: string): number {
  if (!Number.isFinite(ms)) return Number.NaN;
  try {
    // The shared per-zone formatter (wallTimeIn), not a new one per call: a greeting counts days
    // several times, and building a formatter costs far more than formatting with one.
    const { year, month, day } = wallTimeIn(new Date(ms), timeZone || 'UTC');
    // Only four-digit years count: Date.UTC reads years 0-99 as 1900-1999, and the formatter
    // drops the era, so a BC year reads as the AD year of the same number.
    if (year < 1000 || year > 9999 || new Date(ms).getUTCFullYear() < 1) return Number.NaN;
    return Date.UTC(year, month - 1, day);
  } catch {
    return timeZone ? calendarDateUtc(ms) : Number.NaN; // an unknown zone falls back to UTC
  }
}

/**
 * The calendar date `instant` falls on in `timeZone`, as YYYY-MM-DD (UTC for
 * none or unknown; '' for an invalid instant). Two instants are on the same
 * day for the user when their keys match.
 */
export function localDayKey(instant: Date | number, timeZone?: string): string {
  const day = calendarDateUtc(new Date(instant).getTime(), timeZone);
  return Number.isFinite(day) ? new Date(day).toISOString().slice(0, 10) : '';
}

/**
 * A stored target date that has not passed where the user is: later than now, or due today.
 * A date stored as midnight UTC is a date-only target: that calendar day, wherever they are.
 */
export function targetDateAhead(target: number, now: number, timeZone?: string): boolean {
  const due = localDayKey(target, target % DAY_MS === 0 ? undefined : timeZone);
  return target > now || due >= localDayKey(now, timeZone);
}

/** 0 = same calendar day, 1 = yesterday, ...; never negative. */
export function calendarDaysSince(
  from: Date | number | string,
  now: Date | number = Date.now(),
  timeZone?: string
): number {
  const a = calendarDateUtc(new Date(from).getTime(), timeZone);
  const b = calendarDateUtc(new Date(now).getTime(), timeZone);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((b - a) / DAY_MS)) : 0;
}

/**
 * Calendar days from `from`'s date to `to`'s date in the server's own zone (negative when `to` is
 * earlier). Counted on dates, not milliseconds, so the hour and a DST change between don't move it.
 */
export function hostCalendarDaysBetween(from: Date, to: Date): number {
  const day = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(to) - day(from)) / DAY_MS);
}

/** `date`'s calendar date in the server's own zone, as YYYY-MM-DD. */
export function hostDayKey(date: Date): string {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
    .toISOString()
    .slice(0, 10);
}

/** A calendar-day count (calendarDaysSince) as a friend would say it: "yesterday", "4 days ago". */
export function daysAgoInWords(days: number): string {
  if (days === 0) return 'earlier today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `about ${Math.round(days / 7)} weeks ago`;
  return 'a while ago';
}

/**
 * How long ago `from` was, as a friend would say it. In the caller's zone it counts calendar
 * days (daysAgoInWords). With no zone, or one that can't be read, a calendar count would be
 * UTC's days, not theirs: 6 pm Monday to 8 pm Tuesday Eastern is two UTC days (#4648). So it
 * says only how much time has passed, never "today", "yesterday" or "N days ago".
 */
export function agoInWords(
  from: Date | number | string,
  now: Date | number = Date.now(),
  timeZone?: string
): string {
  if (isValidTimeZone(timeZone)) return daysAgoInWords(calendarDaysSince(from, now, timeZone));
  const hours = Math.max(0, new Date(now).getTime() - new Date(from).getTime()) / HOUR_MS;
  if (hours < 1.5) return 'about an hour ago';
  if (hours < 24) return `about ${Math.round(hours)} hours ago`;
  if (hours < 48) return 'about a day ago';
  if (hours < 7 * 24) return 'a few days ago';
  return daysAgoInWords(Math.round(hours / 24)); // weeks or "a while ago": no calendar word
}

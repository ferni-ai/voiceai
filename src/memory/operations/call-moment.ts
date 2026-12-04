/**
 * The date a call happened, written for a memory prompt.
 *
 * The end-of-call summarizer and the fact extractor never saw when the call
 * took place, so "my interview is tomorrow" could only be stored as
 * "tomorrow": a fact that is wrong a day later and that nothing can ever
 * supersede. This line gives both prompts the call's date in the caller's
 * own time zone (an 8pm call in Denver is already the next day in UTC), the
 * weekday, and the dates of the next seven days, and asks for absolute
 * dates. Computing the days here means the model only has to look them up.
 *
 * @module memory/operations/call-moment
 */

import { isValidTimeZone, wallTimeIn } from '../../utils/time-zone.js';

const WEEK = 7;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// The line reads the caller's clock from the shared per-zone formatter (wallTimeIn) and counts
// the days ahead in UTC arithmetic, not from ten new Intl.DateTimeFormat objects per line.
function validZone(timeZone: string | undefined): string | undefined {
  return isValidTimeZone(timeZone) ? timeZone : undefined;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** YYYY-MM-DD and weekday of a calendar date (month 1-12). */
function dayOf(year: number, month: number, day: number): { ymd: string; weekday: string } {
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return { ymd: `${year}-${pad2(month)}-${pad2(day)}`, weekday };
}

/** Morning, afternoon, evening or night for a local hour (0-23). */
export function partOfDay(hour: number): string {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

function dayPart(hour: number): string {
  const part = partOfDay(hour);
  return part === 'night' ? 'at night' : `in the ${part}`;
}

/** Local HH:MM (24 h) of an instant in a zone. */
function localTime(at: Date, timeZone: string): { hhmm: string; hour: number } {
  const { hour, minute } = wallTimeIn(at, timeZone);
  return { hhmm: `${pad2(hour)}:${pad2(minute)}`, hour };
}

/** YYYY-MM-DD and weekday of an instant in a zone. */
function localDay(at: Date, timeZone: string): { ymd: string; weekday: string } {
  // wallTimeIn drops the era: a BC instant would come back as an AD year, so it throws as a year
  // outside 1000-9999 does in addDays (the old formatter wrote such a date as if it were AD)
  if (at.getUTCFullYear() < 1) throw new RangeError('Invalid time value');
  const { year, month, day } = wallTimeIn(at, timeZone);
  return dayOf(year, month, day);
}

/** The calendar day `days` after a YYYY-MM-DD, with its weekday. */
function addDays(ymd: string, days: number): { ymd: string; weekday: string } {
  const d = new Date(`${ymd}T12:00:00Z`);
  // A year outside 1000-9999 writes no four-digit date to parse; throw as the old formatter did,
  // never pad the NaN fields into "NaN-NaN-NaN"
  if (Number.isNaN(d.getTime())) throw new RangeError('Invalid time value');
  d.setUTCDate(d.getUTCDate() + days);
  return dayOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * The prompt line naming when the call took place. `timeZone` is the
 * caller's IANA zone where known; without it the date is given in UTC and
 * labelled so. Throws RangeError for an instant that isn't a finite time (an
 * invalid Date): a clock must never tell the model a guessed time.
 */
export function callMomentLine(at: Date, timeZone?: string): string {
  const zone = validZone(timeZone);
  const today = localDay(at, zone ?? 'UTC');
  const time = localTime(at, zone ?? 'UTC');
  const ahead = Array.from({ length: WEEK }, (_, i) => {
    const d = addDays(today.ymd, i + 1);
    return `${i === 0 ? 'tomorrow' : d.weekday} ${d.ymd}`;
  });
  return (
    `This call took place on ${today.weekday}, ${today.ymd}, ${dayPart(time.hour)} ` +
    `(${time.hhmm} ${zone ?? 'UTC, caller time zone unknown'}). Use that local time of day; ` +
    `never describe the call's time in UTC. ` +
    `Write every plan, event or time reference as an absolute date (YYYY-MM-DD), never as "tomorrow", ` +
    `"next week" or a bare weekday. Next seven days: ${ahead.join(', ')}.`
  );
}

// The caller's zone per session: kept in utils so tools that schedule things
// read the same record the memory writers do.
export { callerTimeZoneFor, rememberCallerTimeZone } from '../../utils/caller-time-zone.js';

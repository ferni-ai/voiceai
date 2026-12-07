/**
 * Independent clock oracles for the context-fact rows (#4648). A builder's rendered fact is
 * compared with a value computed here from one primitive (an instant's wall-clock fields in a
 * zone, read with formatToParts) plus plain calendar arithmetic: no builder helper, no shared
 * part-of-day, weekday or day-count code, so the two can't share a bug. (No Temporal: CI runs
 * Node 22.)
 */
import { expect } from 'vitest';

/** UTC, both US coasts, a whole-hour DST zone, a half-hour DST zone, and a half-hour no-DST zone. */
export const ZONES = [
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Australia/Lord_Howe',
  'Asia/Kolkata',
] as const;

/** Local wall times swept on each day: both sides of every part-of-day boundary, and midnight. */
export const WALL_TIMES: Array<[number, number]> = [
  [0, 30],
  [4, 59],
  [5, 0],
  [11, 59],
  [12, 0],
  [16, 59],
  [17, 0],
  [20, 59],
  [21, 0],
  [23, 30],
];

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const DAY_MS = 86_400_000;

/** An instant's wall clock in a zone. `dow` is 0 = Sunday, from the date alone. */
export interface Wall {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dow: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();
export function wall(at: Date, zone: string): Wall {
  let f = formats.get(zone);
  if (!f) {
    const o = {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    } as const;
    f = new Intl.DateTimeFormat('en-US', { ...o, hourCycle: 'h23', timeZone: zone });
    formats.set(zone, f);
  }
  // One formatToParts per instant, not one per field: the year sweeps call this ~200k times.
  const parts = f.formatToParts(at);
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  const [year, month, day] = [n('year'), n('month'), n('day')];
  return {
    year,
    month,
    day,
    hour: n('hour') % 24,
    minute: n('minute'),
    dow: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** Minutes the zone's wall clock runs ahead of UTC at this instant. */
export function offsetMinutes(at: Date, zone: string): number {
  const w = wall(at, zone);
  const naive = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  return Math.round((naive - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/** The instant a wall time names in a zone (a time a DST jump skips lands just after the jump). */
export function atWall(
  zone: string,
  date: { year: number; month: number; day: number },
  [hour, minute]: [number, number]
): Date {
  const naive = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  const first = naive - offsetMinutes(new Date(naive), zone) * 60_000;
  return new Date(naive - offsetMinutes(new Date(first), zone) * 60_000);
}

export interface Moment {
  zone: string;
  at: Date;
  local: Wall;
}

/** Every day of `year` in each zone at the given wall times; `local` is read back from the instant. */
export function* sweep(
  year: number,
  zones: readonly string[] = ZONES,
  times = WALL_TIMES
): Generator<Moment> {
  for (const zone of zones) {
    for (let t = Date.UTC(year, 0, 1); new Date(t).getUTCFullYear() === year; t += DAY_MS) {
      const d = new Date(t);
      const date = { year, month: d.getUTCMonth() + 1, day: d.getUTCDate() };
      for (const time of times) {
        const at = atWall(zone, date, time);
        yield { zone, at, local: wall(at, zone) };
      }
    }
  }
}

/** The tz data the rows rely on is really there: a row can't pass by reading every zone as UTC. */
export function expectRealOffsets(): void {
  const off = (zone: string, iso: string): number => offsetMinutes(new Date(iso), zone);
  expect(off('America/New_York', '2028-01-15T12:00:00Z')).toBe(-300);
  expect(off('America/New_York', '2028-07-15T12:00:00Z')).toBe(-240);
  expect(off('Australia/Lord_Howe', '2028-01-15T12:00:00Z')).toBe(660);
  expect(off('Australia/Lord_Howe', '2028-07-15T12:00:00Z')).toBe(630);
  expect(off('Asia/Kolkata', '2028-07-15T12:00:00Z')).toBe(330);
}

/** The part of the day the prompts promise: morning 5-11, afternoon 12-16, evening 17-20, night. */
export function specPartOfDay(hour: number): string {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

/** "3:05 PM": a pattern, since ICU may put a narrow no-break space before the AM/PM. */
export function clock12(w: Wall): RegExp {
  const h = w.hour % 12 === 0 ? 12 : w.hour % 12;
  return new RegExp(`\\b${h}:${String(w.minute).padStart(2, '0')}\\s${w.hour < 12 ? 'AM' : 'PM'}`);
}

/** Calendar days from `from` to `to` where the caller lives (0 = the same local date). */
export function calendarDaysIn(zone: string, from: Date, to: Date): number {
  const date = (d: Date): number => {
    const w = wall(d, zone);
    return Date.UTC(w.year, w.month - 1, w.day);
  };
  return Math.round((date(to) - date(from)) / DAY_MS);
}

/** Words a time-of-day fact uses: none may appear when the caller's clock is unknown. */
export const PART_WORDS = /\b(morning|afternoon|evening|night)\b/i;

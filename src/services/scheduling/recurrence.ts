/**
 * When a repeating reminder comes round next, on the person's own wall clock.
 *
 * One rule for the recurringReminder tool (its first occurrence) and the
 * delivery job (every one after, reminder-repeats.ts). Biweekly counts two
 * weeks from the occurrence before it; a monthly day past the month's end
 * (the 31st in April) falls on the month's last day.
 *
 * @module services/scheduling/recurrence
 */

import { WallClock } from '../../utils/time-zone.js';

export type RecurrencePattern =
  | { type: 'daily' }
  | { type: 'weekdays' } // Mon-Fri
  | { type: 'weekends' } // Sat-Sun
  | { type: 'weekly'; dayOfWeek: number } // 0=Sun, 6=Sat
  | { type: 'biweekly'; dayOfWeek: number }
  | { type: 'monthly'; dayOfMonth: number }
  | { type: 'custom'; days: number[] }; // Array of day numbers

const DAY_MS = 24 * 60 * 60 * 1000;
/** Long enough to reach any monthly day. */
const MAX_DAYS = 62;

function lastDayOfMonth(day: WallClock, zone: string): number {
  const end = new WallClock(day.toDate(), zone);
  end.setDate(1);
  end.setMonth(end.getMonth() + 1);
  end.setDate(0);
  return end.getDate();
}

function matches(pattern: RecurrencePattern, day: WallClock, zone: string): boolean {
  const dow = day.getDay();
  switch (pattern.type) {
    case 'daily':
      return true;
    case 'weekdays':
      return dow >= 1 && dow <= 5;
    case 'weekends':
      return dow === 0 || dow === 6;
    case 'weekly':
    case 'biweekly':
      return dow === pattern.dayOfWeek;
    case 'monthly':
      return day.getDate() === Math.min(pattern.dayOfMonth, lastDayOfMonth(day, zone));
    case 'custom':
      return pattern.days.includes(dow);
  }
}

/**
 * The first time after `after` that `pattern` comes round at `time` ("HH:MM") in
 * `zone`, as epoch ms. With `previous` (the occurrence just gone), a biweekly rule
 * skips the week in between; null when nothing matches (an empty custom list).
 */
export function nextOccurrence(
  pattern: RecurrencePattern,
  time: string,
  zone: string,
  after: Date = new Date(),
  previous?: number
): number | null {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const from =
    pattern.type === 'biweekly' && previous !== undefined
      ? new Date(Math.max(after.getTime(), previous + 13 * DAY_MS))
      : after;
  const day = new WallClock(from, zone);
  day.setHours(hours, minutes, 0, 0);
  for (let i = 0; i <= MAX_DAYS; i++) {
    if (day.toDate() > from && matches(pattern, day, zone)) return day.toDate().getTime();
    day.setDate(day.getDate() + 1);
    day.setHours(hours, minutes, 0, 0);
  }
  return null;
}

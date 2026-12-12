/**
 * When a returning caller last talked, as the hello is told it (#4648): the calendar-day count
 * where they are, and the words for it. With no zone the words say only the time passed, never
 * a calendar day counted in UTC; the day count itself is unchanged.
 *
 * @module agents/multi-agent/greeting-time
 */

import { agoInWords, calendarDaysSince, daysAgoInWords } from '../../utils/calendar-days.js';

/** The last call's time facts on a caller's history (CallerHistory extends this). */
export interface LastCallTimes {
  /** Calendar days since the last call where they are: "yesterday" is a date, not 24-48 hours. */
  daysSince?: number;
  /** When they last talked, in words: no calendar-day word without their zone. */
  lastTalked?: string;
}

/** The time facts for a last call at `last` (ms since epoch), seen at `now`, where the caller is. */
export function lastCallTimes(last: number, now: Date, timeZone?: string): LastCallTimes {
  return {
    daysSince: calendarDaysSince(last, now, timeZone),
    lastTalked: agoInWords(last, now, timeZone),
  };
}

/** "Last time you talked" for the hello: the words, or a hand-built history's day count. */
export function lastTalkedWords(history: LastCallTimes): string | undefined {
  if (history.lastTalked !== undefined) return history.lastTalked;
  return history.daysSince === undefined ? undefined : daysAgoInWords(history.daysSince);
}

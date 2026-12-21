/**
 * What Ferni is told about the date and time.
 *
 * The session prompt used to state the server's clock ("The current time is
 * 11:40 PM") with no zone: LiveKit Cloud runs in UTC, so an evening call on
 * the US east coast read as near midnight. And the character (who "still
 * wakes around five") filled its own day from the backstory: at 7:30 pm
 * Eastern it was "watching the morning light creep in and having my first
 * coffee" (dev, 2026-09-30). The caller's local time and part of the day,
 * and one rule that Ferni's own day keeps step with it, fix both.
 *
 * @module agents/shared/time-context
 */

import { formatInZone, isValidTimeZone, wallTimeIn } from '../../utils/time-zone.js';

export { isValidTimeZone };

/**
 * The caller's hour (0-23), or null when their time zone isn't known. The
 * agent runs in UTC, so the server's own hour is wrong for almost everyone:
 * a 1 a.m. Eastern greeting said "how's your morning going" (dev, 2026-10-06).
 */
export function callerHour(now: Date, callerTimeZone?: string): number | null {
  if (!isValidTimeZone(callerTimeZone)) return null;
  // The shared per-zone formatter (wallTimeIn), not a new one per call: the hour is read on
  // every greeting, handoff and idle check, and building a formatter costs far more than using one.
  return wallTimeIn(now, callerTimeZone).hour;
}

/**
 * The caller's zone sets their clock and nothing else. The line used to carry the zone id
 * ("2:21 PM (Asia/Bangkok)"), and after only "Hey Ferni" the model said "Afternoon in Bangkok,
 * huh" (nightly, 2026-11-28): a place the caller never named. A zone isn't where someone is
 * (travel, a VPN, a phone set by hand), so the model sees the local time and day, never the id.
 */
export const CLOCK_IS_NOT_A_PLACE =
  "That's only their clock, not where they are: never name a city, country or place from it.";

export function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' | 'night' {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

/** The prompt's date/time section, in the caller's zone when known. */
export function timeContext(now: Date, callerTimeZone?: string): string {
  const rules =
    "Use this naturally; don't announce it unless asked. When you talk about your own day, keep it in step with this time of day.";
  if (!isValidTimeZone(callerTimeZone)) {
    // An instant that isn't a finite time wrote "Invalid Date" (toLocaleDateString); formatInZone
    // throws for it, and this runs on the turn path.
    const date = Number.isNaN(now.getTime())
      ? 'Invalid Date'
      : formatInZone(now, 'UTC', {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        });
    return `
---

## Current Date & Time

Today is ${date} (UTC). You don't know the caller's local time: don't greet them by time of day or assume it's morning or night for them. If it matters, ask.
When you talk about your own day, keep it vague about the hour.
`;
  }
  // A toLocale*String call with options builds a new formatter (native ICU memory) every time;
  // formatInZone keeps one per zone and option set.
  const date = formatInZone(now, callerTimeZone, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const time = formatInZone(now, callerTimeZone, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const { hour } = wallTimeIn(now, callerTimeZone);
  return `
---

## Current Date & Time

For the caller it's ${date}, ${time}: ${partOfDay(hour)}.
${CLOCK_IS_NOT_A_PLACE}
${rules}
If someone asks what day or time it is, you know the answer.
`;
}

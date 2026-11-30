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

import { isValidTimeZone } from '../../utils/time-zone.js';

export { isValidTimeZone };

/**
 * The caller's hour (0-23), or null when their time zone isn't known. The
 * agent runs in UTC, so the server's own hour is wrong for almost everyone:
 * a 1 a.m. Eastern greeting said "how's your morning going" (dev, 2026-10-06).
 */
export function callerHour(now: Date, callerTimeZone?: string): number | null {
  if (!isValidTimeZone(callerTimeZone)) return null;
  const h = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    hourCycle: 'h23',
    timeZone: callerTimeZone,
  }).format(now);
  return Number(h) % 24;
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
    const date = now.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
    return `
---

## Current Date & Time

Today is ${date} (UTC). You don't know the caller's local time: don't greet them by time of day or assume it's morning or night for them. If it matters, ask.
When you talk about your own day, keep it vague about the hour.
`;
  }
  const date = now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: callerTimeZone,
  });
  const time = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: callerTimeZone,
  });
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: callerTimeZone,
    }).format(now)
  );
  return `
---

## Current Date & Time

For the caller it's ${date}, ${time}: ${partOfDay(hour)}.
${CLOCK_IS_NOT_A_PLACE}
${rules}
If someone asks what day or time it is, you know the answer.
`;
}

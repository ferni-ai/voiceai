/**
 * The guard an event title or location passes through before a calendar read
 * speaks it (CALENDAR_TITLE_GUARD). Anyone who sends an invite writes both, so
 * the guard treats them as data. It lives above this layer: the web-data guard in
 * services/coach-media is registered by calendar-title-guard-register.ts,
 * which the agent's job executor loads. A process that never registers one
 * says "An event" for every title and drops every location, never quoting either.
 *
 * @module tools/domains/calendar/title-guard
 */

/** Said for an event whose title the guard empties, or when no guard is registered. */
const UNNAMED_EVENT = 'An event';

let guard: ((title: string) => string) | undefined;

/** Make `next` the guard, replacing any earlier one; undefined clears it. */
export function setCalendarTitleGuard(next: ((title: string) => string) | undefined): void {
  guard = next;
}

/**
 * An event title through the registered guard, or "An event" when nothing is
 * left, none is registered, or the guard throws.
 */
export function guardedTitle(title: string): string {
  return guardedText(title) || UNNAMED_EVENT;
}

/**
 * An event location through the same guard, or "" when nothing is left, none
 * is registered, or the guard throws; the caller then drops the location.
 */
export function guardedLocation(location: string): string {
  return guardedText(location);
}

function guardedText(text: string): string {
  if (!guard) return '';
  try {
    return guard(text);
  } catch {
    return '';
  }
}

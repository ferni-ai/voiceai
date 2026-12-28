/**
 * The guard an event title passes through before a calendar read speaks it
 * (CALENDAR_TITLE_GUARD). Anyone who sends an invite writes its title, so the
 * guard treats it as data. It lives above this layer: the web-data guard in
 * services/coach-media is registered by calendar-title-guard-register.ts,
 * which the agent's job executor loads. A process that never registers one
 * says "An event" for every title, never the title itself.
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
  if (!guard) return UNNAMED_EVENT;
  try {
    return guard(title) || UNNAMED_EVENT;
  } catch {
    return UNNAMED_EVENT;
  }
}

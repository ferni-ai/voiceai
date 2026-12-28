import type { FlagSpec } from '../flag-spec.js';

// on: a Google Calendar read the limiter or Google refuses is retried with backoff (Retry-After
// honoured), then that user's breaker stops their reads for a cooldown and logs once per window, and
// a calendar tool read that hit it returns a structured 'calendar unavailable' status instead of an
// empty calendar (services/identity/google-calendar-read-guard.ts). Off: an empty result and a
// warning per read. Not covered: the text chat executor's getCalendarToday (calendar-executor.ts)
// reads without that status, so there a refused read still falls back as the day's events.

export const GOOGLE_CALENDAR_READ_BACKOFF = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-27',
  issue: '#6348',
} as const satisfies FlagSpec;

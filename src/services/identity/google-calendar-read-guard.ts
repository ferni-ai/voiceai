/**
 * Google Calendar reads that back off instead of reading as an empty calendar
 * (GOOGLE_CALENDAR_READ_BACKOFF, #6348).
 *
 * Off (today): a read the local limiter denies returns no events and logs two
 * warnings, so a calendar tool answers as if the day were clear, and a day-by-day
 * reader logs a pair per read. A Google 429 throws at once, with no backoff.
 *
 * On: reads go through one process-wide retry and circuit breaker
 * (google-calendar-read-breaker.ts), and a calendar tool read that hit a refused
 * read is told so as a structured status (withGoogleReadStatus), never an empty
 * calendar.
 *
 * @module services/identity/google-calendar-read-guard
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { flagOn, type Env } from '../../config/env-flag.js';
import { getRateLimiter } from '../../tools/rate-limiter.js';
import {
  createReadGuard,
  GoogleCalendarUnavailableError,
  type CalendarUnavailableReason,
} from './google-calendar-read-breaker.js';

export const googleReadBackoffOn = (env: Env = process.env): boolean =>
  flagOn('GOOGLE_CALENDAR_READ_BACKOFF', env);

/** The marker a calendar tool read carries, so a refused Google read inside it is seen. */
interface ReadStatus {
  unavailable?: { reason: CalendarUnavailableReason; retryAfterMs: number };
}
const currentRead = new AsyncLocalStorage<ReadStatus>();

function markRead(error: GoogleCalendarUnavailableError): void {
  const read = currentRead.getStore();
  if (read) read.unavailable = { reason: error.reason, retryAfterMs: error.retryAfterMs };
}

/** The structured status a calendar tool returns when Google could not be read. */
export interface CalendarUnavailableStatus {
  calendar: 'unavailable';
  provider: 'google';
  reason: CalendarUnavailableReason;
  retryAfterSeconds: number;
  /** Events from Google may be missing from partialAnswer; empty there does not mean free. */
  eventsMayBeMissing: true;
  partialAnswer: unknown;
}

/**
 * A calendar tool read. Flag on and a Google read inside `run` refused: the
 * structured status, carrying what `run` still answered from other sources.
 * Otherwise what `run` returns, unchanged. Off: `run` alone.
 */
export async function withGoogleReadStatus<T>(
  run: () => Promise<T>,
  env: Env = process.env
): Promise<T | CalendarUnavailableStatus> {
  if (!googleReadBackoffOn(env)) return run();
  const read: ReadStatus = {};
  const out = await currentRead.run(read, run);
  if (!read.unavailable) return out;
  return {
    calendar: 'unavailable',
    provider: 'google',
    reason: read.unavailable.reason,
    retryAfterSeconds: Math.ceil(read.unavailable.retryAfterMs / 1000),
    eventsMayBeMissing: true,
    partialAnswer: out,
  };
}

/** One guard per process: Google's quota is the project's, so one breaker for every caller. */
const defaultGuard = createReadGuard({
  fetch: async (url, init) => {
    const res = await fetch(url, init);
    return {
      ok: res.ok,
      status: res.status,
      retryAfter: res.headers.get('retry-after'),
      body: async () => res.text(),
      json: async () => (await res.json()) as unknown,
    };
  },
  sleep: async (ms) => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  },
  now: () => Date.now(),
  tryAcquire: () => getRateLimiter('google-calendar').tryAcquire(),
  random: Math.random,
  onRefused: markRead,
});

/** A Google Calendar list read (`items`) through the process's guard (flag on only). */
export async function guardedGoogleItems<T>(
  url: string,
  accessToken: string,
  label: string
): Promise<T[]> {
  const page = await defaultGuard.getJson<{ items?: T[] }>(url, accessToken, label);
  return page.items ?? [];
}

/**
 * The calendar service's "Google failed, falling back" line, on its own logger: a
 * refused read was already logged once for its window by the guard, so not per read.
 */
export function logGoogleFallback(
  logger: { error: (fields: object, msg: string) => void },
  error: unknown,
  userId: string
): void {
  if (error instanceof GoogleCalendarUnavailableError) return;
  logger.error({ error: String(error), userId }, 'Google Calendar failed, falling back');
}

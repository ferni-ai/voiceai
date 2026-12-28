/**
 * Google Calendar reads that back off instead of reading as an empty calendar
 * (GOOGLE_CALENDAR_READ_BACKOFF, #6348).
 *
 * Off (today): a read the local limiter denies returns no events and logs two
 * warnings, so a calendar tool answers as if the day were clear, and a day-by-day
 * reader logs a pair per read. A Google 429 throws at once, with no backoff.
 *
 * On: each user's reads go through that user's own retry and circuit breaker
 * (google-calendar-read-breaker.ts), so one user's refusal never refuses another
 * user's read, and a calendar tool read that hit a refused read is told so as a
 * structured status (withGoogleReadStatus), never an empty calendar.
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
  type ReadGuard,
  type ReadGuardDeps,
} from './google-calendar-read-breaker.js';

export const googleReadBackoffOn = (env: Env = process.env): boolean =>
  flagOn('GOOGLE_CALENDAR_READ_BACKOFF', env);

/** The marker a calendar tool read carries, so a refused Google read inside it is seen. */
interface ReadStatus {
  unavailable?: { reason: CalendarUnavailableReason; retryAfterMs: number };
  /** Events another source listed in place of a Google read that failed (the service's fallback). */
  listedWithoutGoogle: number;
}
const currentRead = new AsyncLocalStorage<ReadStatus>();

function markRead(error: GoogleCalendarUnavailableError): void {
  const read = currentRead.getStore();
  if (read) read.unavailable = { reason: error.reason, retryAfterMs: error.retryAfterMs };
}

/** The calendar service's fallback for a failed Google read: counts what it listed, returns it. */
export function listedWithoutGoogle<E>(events: E[]): E[] {
  const read = currentRead.getStore();
  if (read) read.listedWithoutGoogle += events.length;
  return events;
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
 * structured status, whose partialAnswer is `partial` of what `run` answered and
 * of how many events other sources listed in its place. Otherwise what `run`
 * returns, unchanged. Off: `run` alone.
 */
export async function withGoogleReadStatus<T>(
  run: () => Promise<T>,
  partial: (out: T, listedWithoutGoogle: number) => unknown,
  env: Env = process.env
): Promise<T | CalendarUnavailableStatus> {
  if (!googleReadBackoffOn(env)) return run();
  const read: ReadStatus = { listedWithoutGoogle: 0 };
  const out = await currentRead.run(read, run);
  if (!read.unavailable) return out;
  return {
    calendar: 'unavailable',
    provider: 'google',
    reason: read.unavailable.reason,
    retryAfterSeconds: Math.ceil(read.unavailable.retryAfterMs / 1000),
    eventsMayBeMissing: true,
    partialAnswer: partial(out, read.listedWithoutGoogle),
  };
}

const guardDeps: ReadGuardDeps = {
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
};

/**
 * One guard per user: a 429 or a per-user quota (userRateLimitExceeded) and its
 * Retry-After are about that user's reads, so they open that user's breaker only.
 * This process's own limiter (tryAcquire) stays shared, because it is the process's
 * budget for every user; a refusal there pauses only the refused user, for a second.
 */
const guards = new Map<string, ReadGuard>();
/** Users kept at once; past it the closed guards go first, then the oldest. */
const MAX_GUARDS = 1_000;

function guardFor(userId: string): ReadGuard {
  const known = guards.get(userId);
  if (known) return known;
  // A dropped user's breaker restarts closed: at worst one extra Google read, never a skipped one.
  if (guards.size >= MAX_GUARDS) {
    for (const [id, guard] of guards) if (guard.state() === 'closed') guards.delete(id);
    const oldest = guards.keys().next();
    if (guards.size >= MAX_GUARDS && !oldest.done) guards.delete(oldest.value);
  }
  const guard = createReadGuard(guardDeps);
  guards.set(userId, guard);
  return guard;
}

/** A Google Calendar list read (`items`) through `userId`'s own guard (flag on only). */
export async function guardedGoogleItems<T>(
  userId: string,
  url: string,
  accessToken: string,
  label: string
): Promise<T[]> {
  const page = await guardFor(userId).getJson<{ items?: T[] }>(url, accessToken, label);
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

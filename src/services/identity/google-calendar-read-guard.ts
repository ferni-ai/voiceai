/**
 * Google Calendar reads that back off instead of reading as an empty calendar
 * (GOOGLE_CALENDAR_READ_BACKOFF, #6348).
 *
 * Off (today): a read the local limiter denies returns no events and logs two
 * warnings, so a calendar tool answers as if the day were clear, and a day-by-day
 * reader logs a pair per read. A Google 429 throws at once, with no backoff.
 *
 * On: a read is retried a few times with backoff, honouring Retry-After. When it
 * still can't get through, a breaker opens for a cooldown: reads stop reaching
 * Google and throw GoogleCalendarUnavailableError at once, and one line is logged
 * per window, not one per read. After the cooldown one read probes; success
 * closes the breaker. A calendar tool read that hit any of this is told so as a
 * structured status (withGoogleReadStatus), never an empty calendar.
 *
 * @module services/identity/google-calendar-read-guard
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { flagOn, type Env } from '../../config/env-flag.js';
import { getLogger } from '../../utils/safe-logger.js';
import { getRateLimiter } from '../../tools/rate-limiter.js';

const log = getLogger();

export const googleReadBackoffOn = (env: Env = process.env): boolean =>
  flagOn('GOOGLE_CALENDAR_READ_BACKOFF', env);

export type CalendarUnavailableReason = 'rate_limited' | 'unreachable';

/** A Google Calendar read that could not be made; not an empty calendar. */
export class GoogleCalendarUnavailableError extends Error {
  constructor(
    readonly reason: CalendarUnavailableReason,
    readonly retryAfterMs: number
  ) {
    super(`google calendar ${reason}`);
    this.name = 'GoogleCalendarUnavailableError';
  }
}

/**
 * Tries per read, the first backoff, and the longest single wait (also the Retry-After cap): a
 * voice reply waits at most two waits, about 4 s, before the breaker answers instead.
 */
export const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 500;
const MAX_WAIT_MS = 2_000;
/** How long the breaker stays open the first time, and the longest it ever stays open. */
const COOLDOWN_MS = 30_000;
const MAX_COOLDOWN_MS = 5 * 60_000;
/** This process's own limiter refills at 5 a second: a short pause, never Google's cooldown. */
const LOCAL_COOLDOWN_MS = 1_000;
/** One "backing off" line per this window, however many reads were refused in it. */
const LOG_WINDOW_MS = 60_000;

const RATE_REASONS = /\b(rateLimitExceeded|userRateLimitExceeded)\b/;

/** What one attempt got back. */
interface Attempt {
  ok: boolean;
  status: number;
  retryAfter: string | null;
  body: () => Promise<string>;
  json: () => Promise<unknown>;
}

export interface ReadGuardDeps {
  fetch: (url: string, init: { headers: Record<string, string> }) => Promise<Attempt>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** The local limiter; false means this process is over its own budget. */
  tryAcquire: () => boolean;
  random: () => number;
}

/** Retry-After as milliseconds: delta-seconds or an HTTP date; undefined when absent or unreadable. */
export function retryAfterMs(header: string | null, now: number): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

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

export interface ReadGuard {
  /** GET `url` as JSON; throws GoogleCalendarUnavailableError or the read's own error. */
  getJson: <T>(url: string, accessToken: string, label: string) => Promise<T>;
  /** For tests and the breaker's own logging. */
  state: () => 'closed' | 'open' | 'half_open';
}

/** One refused attempt: why, Google's Retry-After, and whether it was this process's own limiter. */
interface Refused {
  reason: CalendarUnavailableReason;
  wait?: number;
  local?: boolean;
}
type Got = Refused | { data: unknown };

/** One try at a read: its data, why it was refused, or the read's own error (thrown). */
async function attemptOnce(
  deps: ReadGuardDeps,
  url: string,
  token: string,
  label: string
): Promise<Got> {
  if (!deps.tryAcquire()) return { reason: 'rate_limited', local: true };
  let res: Attempt;
  try {
    res = await deps.fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    return { reason: 'unreachable' };
  }
  if (res.ok) return { data: await res.json() };
  const body = await res.body();
  const limited = res.status === 429 || (res.status === 403 && RATE_REASONS.test(body));
  if (!limited && res.status < 500) throw new Error(`Failed to ${label}: ${body}`); // as before
  const wait = retryAfterMs(res.retryAfter, deps.now());
  return { reason: limited ? 'rate_limited' : 'unreachable', wait };
}

/** One guard per process: Google's quota is the project's, so one breaker for every caller. */
export function createReadGuard(deps: ReadGuardDeps): ReadGuard {
  let openUntil = 0;
  let openReason: CalendarUnavailableReason = 'rate_limited';
  let cooldown = COOLDOWN_MS;
  let probing = false;
  let opened = false;
  let windowStart = -Infinity;
  let refused = 0;

  const state = (): 'closed' | 'open' | 'half_open' =>
    !opened ? 'closed' : deps.now() < openUntil || probing ? 'open' : 'half_open';

  /** Logs the first refusal of a window, with how many the last window held. */
  function noteRefused(error: GoogleCalendarUnavailableError): void {
    refused++;
    const now = deps.now();
    if (now - windowStart < LOG_WINDOW_MS) return;
    log.warn(
      { reason: error.reason, retryAfterMs: error.retryAfterMs, refused },
      'Google Calendar reads backing off'
    );
    windowStart = now;
    refused = 0;
  }

  /** Opens the breaker; a failed probe doubles Google's cooldown, up to MAX_COOLDOWN_MS. */
  function open(last: Refused, probeFailed: boolean): GoogleCalendarUnavailableError {
    const { reason, wait = 0, local } = last;
    if (!local) cooldown = probeFailed ? Math.min(cooldown * 2, MAX_COOLDOWN_MS) : COOLDOWN_MS;
    const ms = local ? LOCAL_COOLDOWN_MS : Math.min(Math.max(cooldown, wait), MAX_COOLDOWN_MS);
    openUntil = deps.now() + ms;
    openReason = reason;
    opened = true;
    return new GoogleCalendarUnavailableError(reason, ms);
  }

  function refuse(error: GoogleCalendarUnavailableError): never {
    markRead(error);
    noteRefused(error);
    throw error;
  }

  function backoff(attempt: number): number {
    const exp = BASE_DELAY_MS * 2 ** attempt;
    return Math.min(MAX_WAIT_MS, exp / 2 + deps.random() * (exp / 2));
  }

  return {
    state,
    async getJson<T>(url: string, accessToken: string, label: string): Promise<T> {
      const now = state();
      if (now === 'open') {
        refuse(new GoogleCalendarUnavailableError(openReason, Math.max(0, openUntil - deps.now())));
      }
      if (now === 'half_open') probing = true;
      try {
        let last: Refused = { reason: 'rate_limited' };
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
          // eslint-disable-next-line no-await-in-loop -- tries are sequential by design
          const got = await attemptOnce(deps, url, accessToken, label);
          if ('data' in got) {
            if (opened) log.info({}, 'Google Calendar reads back');
            opened = false;
            cooldown = COOLDOWN_MS;
            return got.data as T;
          }
          last = got;
          // A probe gets one try; a wait longer than the cap is the breaker's job, not ours.
          if (now === 'half_open' || (got.wait ?? 0) > MAX_WAIT_MS) break;
          // eslint-disable-next-line no-await-in-loop -- the backoff between tries
          if (attempt < MAX_ATTEMPTS - 1) await deps.sleep(got.wait ?? backoff(attempt));
        }
        return refuse(open(last, now === 'half_open'));
      } finally {
        if (now === 'half_open') probing = false;
      }
    },
  };
}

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

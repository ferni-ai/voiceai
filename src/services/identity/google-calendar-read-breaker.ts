/**
 * The retry and circuit breaker behind Google Calendar reads
 * (GOOGLE_CALENDAR_READ_BACKOFF, #6348; google-calendar-read-guard.ts wires it).
 *
 * A read is tried up to MAX_ATTEMPTS times with backoff, honouring Retry-After up
 * to MAX_WAIT_MS. When it still can't get through, the breaker opens: reads stop
 * reaching Google and throw GoogleCalendarUnavailableError at once, and one line is
 * logged per window, not one per read. After the cooldown one read probes; success
 * closes the breaker, failure reopens it for twice as long.
 *
 * @module services/identity/google-calendar-read-breaker
 */
import { getLogger } from '../../utils/safe-logger.js';

const log = getLogger();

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
const MAX_ATTEMPTS = 3;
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
  /** Told of every refused read before it is thrown (the guard marks the tool read with it). */
  onRefused: (error: GoogleCalendarUnavailableError) => void;
}

/** Retry-After as milliseconds: delta-seconds or an HTTP date; undefined when absent or unreadable. */
function retryAfterMs(header: string | null, now: number): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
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

/** A retry-and-breaker reader over `deps`. */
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
    // The local cooldown is per user because the budget it guards (the limiter) is already shared.
    const ms = local ? LOCAL_COOLDOWN_MS : Math.min(Math.max(cooldown, wait), MAX_COOLDOWN_MS);
    openUntil = deps.now() + ms;
    openReason = reason;
    opened = true;
    return new GoogleCalendarUnavailableError(reason, ms);
  }

  function refuse(error: GoogleCalendarUnavailableError): never {
    deps.onRefused(error);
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

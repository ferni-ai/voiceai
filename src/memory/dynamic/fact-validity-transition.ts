/**
 * Nightly upcoming-to-past fact validity transition (MEMORY_VALIDITY Part 2, #4664).
 *
 * Turns dated facts whose validity window has ended (`invalidAt <= now`) into
 * past facts (`validityState: 'past'`, `pastAt`, and an optional caller-zone
 * `pastDateLabel` such as "Thursday (Dec 3)") without mutating or deleting the
 * original fact text or timestamps.
 *
 * Rules:
 * - Undated facts (no `invalidAt`) are skipped.
 * - Facts with `invalidAt` and no `validAt` (e.g. "until May") ARE transitioned
 *   once `invalidAt <= now`, so expired non-event windows are never left behind.
 * - Already-past (`validityState === 'past'`), superseded, forgotten, and
 *   corrected facts are skipped (idempotent).
 * - `pastDateLabel` is formatted strictly in the caller's own IANA time zone
 *   via `formatInZone`, never the server's time zone or UTC. With no valid
 *   caller zone, `pastDateLabel` is omitted.
 *
 * @module memory/dynamic/fact-validity-transition
 */
import { formatInZone, isValidTimeZone } from '../../utils/time-zone.js';

export interface ValidityFactRecord {
  id: string;
  entityName?: string;
  key?: string;
  value?: string;
  factType?: string;
  temporalContext?: string;
  extractedAt?: string;
  validAt?: string;
  invalidAt?: string;
  validityState?: string;
  pastAt?: string;
  pastDateLabel?: string;
  supersededAt?: string;
  forgottenAt?: string;
  correctedAt?: string;
}

export interface PastTransition {
  id: string;
  validityState: 'past';
  pastAt: string;
  pastDateLabel?: string;
}

const WEEKDAY_OPTS: Intl.DateTimeFormatOptions = { weekday: 'long' };
const MONTH_DAY_OPTS: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };

/**
 * Formats an event's start instant as "Thursday (Dec 3)" on the caller's own
 * calendar. Returns undefined when no valid caller time zone is known or the
 * timestamp is invalid — never falls back to the server zone or UTC.
 */
export function formatPastDateLabel(
  validAtIso: string,
  timeZone: string | undefined
): string | undefined {
  if (!isValidTimeZone(timeZone)) return undefined;
  const ms = Date.parse(validAtIso);
  if (!Number.isFinite(ms)) return undefined;
  const instant = new Date(ms);
  const weekday = formatInZone(instant, timeZone, WEEKDAY_OPTS);
  const monthDay = formatInZone(instant, timeZone, MONTH_DAY_OPTS);
  return `${weekday} (${monthDay})`;
}

/**
 * Computes the idempotent set of upcoming-to-past transitions for one user's
 * stored dynamic facts at `now`.
 */
export function planPastTransitions(
  facts: readonly ValidityFactRecord[],
  now: Date,
  timeZone?: string
): PastTransition[] {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return [];
  const nowIso = now.toISOString();
  const transitions: PastTransition[] = [];

  for (const fact of facts) {
    if (fact.forgottenAt || fact.correctedAt || fact.supersededAt) continue;
    if (fact.validityState === 'past') continue;
    if (typeof fact.invalidAt !== 'string' || !fact.invalidAt) continue;

    const endMs = Date.parse(fact.invalidAt);
    if (!Number.isFinite(endMs) || endMs > nowMs) continue;

    const pastDateLabel =
      typeof fact.validAt === 'string' && fact.validAt
        ? formatPastDateLabel(fact.validAt, timeZone)
        : undefined;

    transitions.push({
      id: fact.id,
      validityState: 'past',
      pastAt: nowIso,
      ...(pastDateLabel ? { pastDateLabel } : {}),
    });
  }

  return transitions;
}

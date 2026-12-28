/**
 * Cross-Domain Pattern Hint (`CROSS_DOMAIN_PATTERN_HINT`, off by default).
 *
 * Strictly read-only synthesis across three live domains at call start:
 * 1. Upcoming 24h calendar density (`CalendarEvent[]`)
 * 2. Shared 30-day rolling vocal baseline (`getCachedVocalBaseline`, GDPR-erase aware)
 * 3. Overdue self-commitments (`TrackedCommitment[]`)
 *
 * Fires ONLY when at least 2 domains corroborate so a single busy day or a single
 * naturally soft voice never creates noise. Emits one calm, non-clinical coaching note
 * for Turn-1 `pre-ring-prefetch.ts` (inheriting group-guest and non-owner suppression)
 * and explicitly forbids mentioning acoustic metrics, counts, or telemetry to the caller.
 *
 * @module agents/multi-agent/cross-domain-pattern-hint
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  getCachedVocalBaseline,
  ROLLING_BASELINE_WINDOW_DAYS,
} from '../../intelligence/voice-biomarkers/index.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import type { CalendarEvent } from '../../services/scheduling/index.js';
import type { TrackedCommitment } from './commitment-verifier.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const BASELINE_MAX_AGE_MS = ROLLING_BASELINE_WINDOW_DAYS * DAY_MS;
const PACKED_DAY_EVENT_THRESHOLD = 4;
const MIN_BASELINE_SAMPLES = 3;
const LOW_ENERGY_BASELINE_DB = -24;
const SLOW_RATE_BASELINE_WPS = 2.3;

export function crossDomainPatternHintOn(env: Env = process.env): boolean {
  return flagOn('CROSS_DOMAIN_PATTERN_HINT', env);
}

interface CrossDomainHintInput {
  readonly userId: string;
  readonly events24h: readonly CalendarEvent[];
  readonly commitments: readonly TrackedCommitment[];
  readonly nowMs: number;
  readonly env?: Env;
}

function hasPackedCalendar(events: readonly CalendarEvent[], nowMs: number): boolean {
  let count = 0;
  const horizonMs = nowMs + DAY_MS;
  for (const ev of events) {
    if (ev.cancelled || ev.isAllDay) continue;
    const startMs = ev.startTime instanceof Date ? ev.startTime.getTime() : Number(ev.startTime);
    if (Number.isFinite(startMs) && startMs >= nowMs && startMs <= horizonMs) {
      count += 1;
    }
  }
  return count >= PACKED_DAY_EVENT_THRESHOLD;
}

function hasLowRecentVocalBaseline(userId: string, nowMs: number): boolean {
  const baseline = getCachedVocalBaseline(userId);
  if (!baseline || baseline.sampleCount < MIN_BASELINE_SAMPLES) return false;
  if (nowMs - baseline.updatedAtMs > BASELINE_MAX_AGE_MS) return false;
  const lowEnergy = baseline.energyDb <= LOW_ENERGY_BASELINE_DB;
  const slowPace =
    baseline.speechRateWps !== null && baseline.speechRateWps <= SLOW_RATE_BASELINE_WPS;
  return lowEnergy || slowPace;
}

function hasOverdueSelfCommitment(commitments: readonly TrackedCommitment[]): boolean {
  return commitments.some((c) => c.owner === 'self' && c.status === 'overdue');
}

/**
 * Build one calm, non-clinical Turn-1 coaching hint when >= 2 live domains corroborate.
 * Returns `null` when flag is off or fewer than 2 domains are active.
 */
export function buildCrossDomainPatternHint(input: CrossDomainHintInput): string | null {
  const env = input.env ?? process.env;
  if (!crossDomainPatternHintOn(env) || !input.userId) return null;

  const signals: string[] = [];
  if (hasPackedCalendar(input.events24h, input.nowMs)) {
    signals.push('packed upcoming schedule');
  }
  if (hasLowRecentVocalBaseline(input.userId, input.nowMs)) {
    signals.push('quieter recent vocal energy');
  }
  if (hasOverdueSelfCommitment(input.commitments)) {
    signals.push('overdue self-commitments');
  }

  if (signals.length < 2) return null;

  return (
    `Cross-domain pattern (${signals.join(' and ')}): ` +
    'leave breathing room, check gently how they are holding up, and offer to help trim or defer one non-essential load ' +
    'without citing acoustic readings, meeting counts, or dashboard metrics.'
  );
}

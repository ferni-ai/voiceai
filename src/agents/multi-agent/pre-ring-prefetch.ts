/**
 * Pre-Ring Predictive Context Prefetch (`PRE_RING_CONTEXT_PREFETCH`, off by default).
 *
 * Pre-warms a compact, bounded (<= 1200 ms, fail-open) situational briefing right at call
 * start — combining upcoming calendar events (next 3 hours) and open/overdue commitments —
 * so Ferni answers Turn 1 already in the loop like a real chief of staff.
 *
 * Privacy guard: automatically suppressed whenever a `GROUP_CALL` guest or non-owner
 * single-mic voiceprint is active.
 *
 * @module agents/multi-agent/pre-ring-prefetch
 */

import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { getUpcomingEvents, type CalendarEvent } from '../../services/scheduling/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { hasActiveGroupGuest } from '../group-conversation/group-hearing.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import type { HumanAgencySignals } from '../../services/mccl-agency/index.js';
import { getOpenCommitments, type TrackedCommitment } from './commitment-verifier.js';
import {
  buildCrossDomainPatternHint,
  crossDomainPatternHintOn,
} from './cross-domain-pattern-hint.js';
import { buildEarnedPushbackNote, earnedPushbackCoachingOn } from './earned-pushback-note.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { isVoiceprintNonOwnerActive } from './room-voiceprint-tracker.js';

const log = createLogger({ module: 'PreRingPrefetch' });

function preRingPrefetchOn(env: Env = process.env): boolean {
  return flagOn('PRE_RING_CONTEXT_PREFETCH', env);
}

interface PrefetchEntry {
  briefing: string | null;
  consumed: boolean;
}

const briefingsBySessionId = new Map<string, PrefetchEntry>();

export interface PrefetchSources {
  readonly getEvents?: (userId: string) => CalendarEvent[];
  readonly getDayEvents?: (userId: string) => CalendarEvent[];
  readonly getCommitments?: (userId: string) => TrackedCommitment[];
  readonly nowMs?: number;
  readonly agencySignalsOverride?: HumanAgencySignals;
}

/** Build a compact 1-2 line situational briefing from upcoming calendar + open commitments. */
function buildPreRingBriefing(
  userId: string,
  env: Env,
  sources: PrefetchSources = {}
): string | null {
  const nowMs = sources.nowMs ?? Date.now();
  const parts: string[] = [];
  const includePrefetch = preRingPrefetchOn(env);
  const allCommitments = (
    sources.getCommitments ?? ((uid: string) => getOpenCommitments(uid, nowMs))
  )(userId);

  if (includePrefetch) {
    try {
      const events = (sources.getEvents ?? ((uid: string) => getUpcomingEvents(uid, 3)))(userId)
        .filter((e) => !e.cancelled && !e.isAllDay)
        .slice(0, 2);
      for (const ev of events) {
        const startMs =
          ev.startTime instanceof Date ? ev.startTime.getTime() : Number(ev.startTime);
        const mins = Math.max(1, Math.round((startMs - nowMs) / 60_000));
        if (mins <= 180) {
          parts.push(`Upcoming: "${ev.title.trim().slice(0, 60)}" in ~${mins} min`);
        }
      }
    } catch {
      // Fail open if calendar store isn't available
    }

    for (const c of allCommitments.slice(0, 2)) {
      const tag = c.status === 'overdue' ? 'Overdue loop' : 'Open loop';
      const who = c.owner === 'third_party' && c.counterparty ? ` (${c.counterparty})` : '';
      parts.push(`${tag}${who}: ${c.summary.slice(0, 70)}`);
    }
  }

  if (crossDomainPatternHintOn(env)) {
    let events24h: CalendarEvent[] = [];
    try {
      const loadDay =
        sources.getDayEvents ?? sources.getEvents ?? ((uid: string) => getUpcomingEvents(uid, 24));
      events24h = loadDay(userId);
    } catch {
      // Fail open if calendar store isn't available
    }
    const hint = buildCrossDomainPatternHint({
      userId,
      events24h,
      commitments: allCommitments,
      nowMs,
      env,
    });
    if (hint) parts.push(hint);
  }

  const pushback = buildEarnedPushbackNote({
    commitments: allCommitments,
    nowMs,
    env,
    agencySignalsOverride: sources.agencySignalsOverride,
  });
  if (pushback) parts.push(pushback);

  return parts.length > 0 ? parts.join(' | ') : null;
}

/** Consume the one-shot Turn-1 pre-ring situational briefing (suppressed around guests). */
export function consumePreRingBriefing(sessionId: string): string | null {
  if (hasActiveGroupGuest(sessionId) || isVoiceprintNonOwnerActive(sessionId)) return null;
  const entry = briefingsBySessionId.get(sessionId);
  if (!entry || entry.consumed || !entry.briefing) return null;
  entry.consumed = true;
  return entry.briefing;
}

/** Pre-warm the situational briefing immediately at call start. */
export function installPreRingPrefetch(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  sources: PrefetchSources = {}
): (() => void) | null {
  if (
    (!preRingPrefetchOn(env) && !earnedPushbackCoachingOn(env) && !crossDomainPatternHintOn(env)) ||
    !input.userId
  ) {
    return null;
  }
  const briefing = buildPreRingBriefing(input.userId, env, sources);
  const entry: PrefetchEntry = { briefing, consumed: false };
  briefingsBySessionId.set(input.sessionId, entry);
  if (briefing) {
    log.info({ sessionId: input.sessionId, chars: briefing.length }, 'PRE_RING_BRIEFING_READY');
  }
  const detach = (): void => {
    if (briefingsBySessionId.get(input.sessionId) === entry) {
      briefingsBySessionId.delete(input.sessionId);
    }
  };
  input.cleanupFunctions.push(detach);
  return detach;
}

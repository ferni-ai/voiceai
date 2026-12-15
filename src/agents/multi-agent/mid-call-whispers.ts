/**
 * Proactive Mid-Call Calendar Whispers (`MID_CALL_WHISPERS`, off by default).
 *
 * Like a real human executive assistant tapping you on the shoulder during a long call:
 * checks upcoming calendar events while you're talking and whispers a brief, natural
 * heads-up ~5 minutes before a meeting starts via the serialized `triggerVoiceCallback`
 * + `ChatContext` bus.
 *
 * Privacy guard: automatically suppressed whenever a `GROUP_CALL` guest or non-owner
 * single-mic voiceprint is active so private calendar titles never leak to guests.
 *
 * @module agents/multi-agent/mid-call-whispers
 */

import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { getUpcomingEvents, type CalendarEvent } from '../../services/scheduling/index.js';
import { triggerVoiceCallback } from '../../tools/domains/simple-utilities/index.js';
import { registerInterval } from '../../utils/interval-manager.js';
import { createLogger } from '../../utils/safe-logger.js';
import { hasActiveGroupGuest } from '../group-conversation/group-hearing.js';
import { recordSessionAssistantUpdate } from './frontier-voice-runtime.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { isVoiceprintNonOwnerActive } from './room-voiceprint-tracker.js';

const log = createLogger({ module: 'MidCallWhispers' });

export function midCallWhispersOn(env: Env = process.env): boolean {
  return flagOn('MID_CALL_WHISPERS', env);
}

const DEFAULT_POLL_MS = 45_000;
const MIN_LEAD_MS = 60_000; // >= 1 min before start
const MAX_LEAD_MS = 6 * 60_000; // <= 6 min before start (~5 min heads-up)

export interface WhisperPollOptions {
  readonly pollIntervalMs?: number;
  readonly getEvents?: (userId: string) => CalendarEvent[];
  readonly now?: () => number;
}

function formatWhisper(event: CalendarEvent, minsLeft: number): string {
  const title = event.title.trim().slice(0, 80) || 'your next event';
  const loc = event.location?.trim() ? ` (${event.location.trim().slice(0, 40)})` : '';
  const unit = minsLeft === 1 ? 'minute' : 'minutes';
  return `Quick calendar heads-up: "${title}"${loc} starts in about ${minsLeft} ${unit}.`;
}

/**
 * Evaluate upcoming calendar events once and whisper any due heads-up to the owner.
 * Exported for deterministic unit/E2E testing without real timers.
 */
export function evaluateMidCallWhispers(params: {
  readonly session: object;
  readonly sessionId: string;
  readonly userId: string;
  readonly whisperedIds: Set<string>;
  readonly getEvents?: (userId: string) => CalendarEvent[];
  readonly nowMs?: number;
}): string[] {
  const { session, sessionId, userId, whisperedIds } = params;
  // Privacy: never leak the owner's private calendar while a guest or non-owner voice is present.
  if (hasActiveGroupGuest(sessionId) || isVoiceprintNonOwnerActive(sessionId)) {
    return [];
  }

  const nowMs = params.nowMs ?? Date.now();
  const events = (params.getEvents ?? ((uid: string) => getUpcomingEvents(uid, 1)))(userId);
  const announced: string[] = [];

  for (const ev of events) {
    if (ev.cancelled || ev.remindersDisabled || ev.isAllDay) continue;
    if (whisperedIds.has(ev.id)) continue;
    const startMs = ev.startTime instanceof Date ? ev.startTime.getTime() : Number(ev.startTime);
    const deltaMs = startMs - nowMs;
    if (deltaMs < MIN_LEAD_MS || deltaMs > MAX_LEAD_MS) continue;

    whisperedIds.add(ev.id);
    const minsLeft = Math.max(1, Math.round(deltaMs / 60_000));
    const line = formatWhisper(ev, minsLeft);
    announced.push(line);
    recordSessionAssistantUpdate(sessionId, line);
    log.info({ sessionId, eventId: ev.id, minsLeft }, 'MID_CALL_CALENDAR_WHISPER');
    void triggerVoiceCallback({
      type: 'call_outcome',
      userId,
      message: line,
      priority: 'normal',
      context: { calendarEventId: ev.id, minsLeft },
      session,
    });
  }
  return announced;
}

/**
 * Install periodic mid-call calendar whisper polling on a live call.
 * Zero-cost no-op when `MID_CALL_WHISPERS` is off or there is no signed-in userId.
 */
export function installMidCallWhispers(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  opts: WhisperPollOptions = {}
): (() => void) | null {
  if (!midCallWhispersOn(env) || !input.userId) return null;
  const { session, sessionId, userId, cleanupFunctions } = input;
  const whisperedIds = new Set<string>();
  const pollMs = opts.pollIntervalMs ?? DEFAULT_POLL_MS;

  const tick = (): void => {
    try {
      evaluateMidCallWhispers({
        session,
        sessionId,
        userId,
        whisperedIds,
        getEvents: opts.getEvents,
        nowMs: opts.now?.(),
      });
    } catch (error) {
      log.debug({ sessionId, error: String(error) }, 'Mid-call whisper tick failed');
    }
  };

  const stop = registerInterval(`mid-call-whispers:${sessionId}`, tick, pollMs);
  cleanupFunctions.push(stop);
  return stop;
}

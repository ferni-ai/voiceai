/**
 * Pure cross-channel CommsGovernor: frequency caps, per-topic exponential backoff,
 * cross-channel non-response step-down, unified IANA quiet hours, and Focus hold.
 *
 * Pure by construction: no I/O, no wall clock, no env, no randomness.
 *
 * @module services/messaging/comms-governor
 */
import { focusHold } from './focus.js';
import { checkQuietGate, resolveCaps } from './comms-governor-windows.js';
import type {
  CommsBudgetCaps,
  CommsChannel,
  CommsDecision,
  CommsGovernorRequest,
  CommsGovernorState,
  CommsLedgerEntry,
} from './comms-governor-types.js';

const DAY_MS = 24 * 3_600_000;
const WEEK_MS = 7 * DAY_MS;
const TOPIC_BACKOFF_MS: readonly number[] = [1 * DAY_MS, 3 * DAY_MS, 7 * DAY_MS];
const NON_RESPONSE_STEP_DOWN_COUNT = 2;
const EXTERNAL_CHANNELS: ReadonlySet<CommsChannel> = new Set(['sms', 'push', 'email', 'call']);

function isExternalChannel(channel: CommsChannel): boolean {
  return EXTERNAL_CHANNELS.has(channel);
}

function parseIsoMs(iso: string | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function matchesTopicOrItem(entry: CommsLedgerEntry, req: CommsGovernorRequest): boolean {
  if (req.itemHash && entry.itemHash === req.itemHash) return true;
  if (req.topicHash && entry.topicHash === req.topicHash) return true;
  return false;
}

function latestReplyMs(entries: readonly CommsLedgerEntry[]): number {
  let latest = -Infinity;
  for (const e of entries) {
    const rMs =
      parseIsoMs(e.respondedAt) ?? (e.outcome === 'replied' ? parseIsoMs(e.sentAt) : null);
    if (rMs !== null && rMs > latest) latest = rMs;
  }
  return latest;
}

function checkTopicBackoff(
  req: CommsGovernorRequest,
  entries: readonly CommsLedgerEntry[],
  nowMs: number
): CommsDecision | null {
  if (!req.topicHash && !req.itemHash) return null;
  const related = entries.filter((e) => e.outcome !== 'failed' && matchesTopicOrItem(e, req));
  if (related.length === 0) return null;

  const lastReplyMs = latestReplyMs(related);
  let unanswered = 0;
  let lastTouchMs = -Infinity;
  for (const e of related) {
    const sentMs = parseIsoMs(e.sentAt);
    if (sentMs === null || sentMs <= lastReplyMs || e.outcome === 'replied') continue;
    if (e.outcome === 'dismissed') {
      return { action: 'drop', reason: 'topic-suppressed', channel: req.channel };
    }
    unanswered++;
    if (sentMs > lastTouchMs) lastTouchMs = sentMs;
  }

  if (unanswered === 0) return null;
  const waitMs = TOPIC_BACKOFF_MS[unanswered - 1];
  if (waitMs === undefined) {
    return { action: 'drop', reason: 'topic-suppressed', channel: req.channel };
  }
  const untilMs = lastTouchMs + waitMs;
  return nowMs < untilMs
    ? {
        action: 'hold',
        reason: 'topic-cooldown',
        channel: req.channel,
        holdUntil: new Date(untilMs),
      }
    : null;
}

function checkNonResponseBackoff(
  entries: readonly CommsLedgerEntry[],
  lastUserInteractionAt: Date | undefined
): CommsDecision | null {
  const fromUser = lastUserInteractionAt ? lastUserInteractionAt.getTime() : -Infinity;
  const lastInteractionMs = Math.max(fromUser, latestReplyMs(entries));

  let consecutive = 0;
  for (const e of entries) {
    if (!e.proactive || !isExternalChannel(e.channel)) continue;
    if (e.outcome === 'failed' || e.outcome === 'replied') continue;
    const sentMs = parseIsoMs(e.sentAt);
    if (sentMs !== null && sentMs > lastInteractionMs) consecutive++;
  }
  return consecutive >= NON_RESPONSE_STEP_DOWN_COUNT
    ? { action: 'step_down', reason: 'non-response-backoff', channel: 'in_app' }
    : null;
}

function checkGlobalCaps(
  entries: readonly CommsLedgerEntry[],
  caps: CommsBudgetCaps,
  nowMs: number,
  channel: CommsChannel
): CommsDecision | null {
  const sentTimes: number[] = [];
  for (const e of entries) {
    if (!e.proactive || !isExternalChannel(e.channel) || e.outcome === 'failed') continue;
    const sentMs = parseIsoMs(e.sentAt);
    if (sentMs !== null && sentMs <= nowMs) sentTimes.push(sentMs);
  }
  if (sentTimes.length === 0) return null;

  const inDay = sentTimes.filter((t) => t > nowMs - DAY_MS);
  if (inDay.length >= caps.daily) {
    return {
      action: 'hold',
      reason: 'daily-cap',
      channel,
      holdUntil: new Date(Math.min(...inDay) + DAY_MS),
    };
  }
  const inWeek = sentTimes.filter((t) => t > nowMs - WEEK_MS);
  if (inWeek.length >= caps.weekly) {
    return {
      action: 'hold',
      reason: 'weekly-cap',
      channel,
      holdUntil: new Date(Math.min(...inWeek) + WEEK_MS),
    };
  }
  const latest = Math.max(...sentTimes);
  if (caps.minSpacingMs > 0 && nowMs - latest < caps.minSpacingMs) {
    return {
      action: 'hold',
      reason: 'min-spacing',
      channel,
      holdUntil: new Date(latest + caps.minSpacingMs),
    };
  }
  return null;
}

function evaluateExternalProactive(
  req: CommsGovernorRequest,
  state: CommsGovernorState,
  caps: CommsBudgetCaps
): CommsDecision {
  const { now, prefs, focus, entries } = state;
  const nowMs = now.getTime();
  const hold = focusHold(focus, now);
  if (hold) {
    return { action: 'hold', reason: 'focus-hold', channel: req.channel, holdUntil: hold.capUntil };
  }
  return (
    checkQuietGate(now, state.timeZone, prefs, req.channel) ??
    checkTopicBackoff(req, entries, nowMs) ??
    checkNonResponseBackoff(entries, state.lastUserInteractionAt) ??
    checkGlobalCaps(entries, caps, nowMs, req.channel) ?? {
      action: 'allow',
      reason: 'ok',
      channel: req.channel,
    }
  );
}

/**
 * Evaluate whether an outbound communication may go out now, should be held,
 * stepped down to in-app, or dropped.
 */
export function evaluateCommsGovernor(
  req: CommsGovernorRequest,
  state: CommsGovernorState
): CommsDecision {
  const { now, prefs, focus, entries } = state;
  if (req.priority === 'urgent' || req.priority === 'responsive') {
    return { action: 'allow', reason: 'ok', channel: req.channel };
  }
  if (req.priority === 'user_requested') {
    const hold = isExternalChannel(req.channel) ? focusHold(focus, now) : undefined;
    if (hold && !hold.remindersThrough) {
      return {
        action: 'hold',
        reason: 'focus-hold',
        channel: req.channel,
        holdUntil: hold.capUntil,
      };
    }
    return { action: 'allow', reason: 'ok', channel: req.channel };
  }
  const caps = resolveCaps(prefs);
  if (prefs.proactiveFrequency === 'off' || caps.daily <= 0 || caps.weekly <= 0) {
    return { action: 'drop', reason: 'proactive-off', channel: req.channel };
  }
  if (prefs.snoozeUntil && now.getTime() < prefs.snoozeUntil.getTime()) {
    return {
      action: 'hold',
      reason: 'snoozed',
      channel: req.channel,
      holdUntil: prefs.snoozeUntil,
    };
  }
  if (!isExternalChannel(req.channel)) {
    return (
      checkTopicBackoff(req, entries, now.getTime()) ?? {
        action: 'allow',
        reason: 'ok',
        channel: req.channel,
      }
    );
  }
  return evaluateExternalProactive(req, state, caps);
}

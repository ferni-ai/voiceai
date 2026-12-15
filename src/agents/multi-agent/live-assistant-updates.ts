/**
 * Real-Time Mid-Call Assistant Outcome Bus (`LIVE_ASSISTANT_UPDATES`, off by default).
 *
 * Closes the cross-worker feedback loop so Ferni proactively reports completed outreach
 * calls, background tasks, and inbound SMS replies *while the user is actively talking*:
 * 1. Listens on the active LiveKit room data channel for structured completion packets
 *    (`on_behalf_call_complete`, `background_result_complete`, `inbound_sms_reply`,
 *    `outreach_outcome`) sent by outbound call workers, background executors, or webhooks.
 * 2. Deduplicates by `eventId` and records every outcome into `frontier-voice-runtime`
 *    (`recordSessionAssistantUpdate`) so even if an alert is cut off, Ferni's next turn
 *    still knows the exact outcome.
 * 3. Fires `triggerVoiceCallback()` into the session's serialized `createCallAlertSpeaker`
 *    so Ferni delivers the update naturally at the next conversational pause (<100 ms cross-worker).
 *
 * @module agents/multi-agent/live-assistant-updates
 */

import { getJobContext } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  triggerVoiceCallback,
  type VoiceCallbackType,
} from '../../tools/domains/simple-utilities/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { recordSessionAssistantUpdate } from './frontier-voice-runtime.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';

const log = createLogger({ module: 'LiveAssistantUpdates' });

export function liveAssistantUpdatesOn(env: Env = process.env): boolean {
  return flagOn('LIVE_ASSISTANT_UPDATES', env);
}

export interface ParsedLiveAssistantUpdate {
  readonly eventId: string;
  readonly callbackType: VoiceCallbackType;
  readonly summary: string;
  readonly contactName?: string;
  readonly priority: 'normal' | 'high';
}

interface DataRoomLike {
  readonly localParticipant?: { readonly identity?: string };
  readonly on: (
    event: string,
    handler: (payload: Uint8Array, participant?: { identity?: string }) => void
  ) => unknown;
  readonly off: (
    event: string,
    handler: (payload: Uint8Array, participant?: { identity?: string }) => void
  ) => unknown;
}

function isDataRoom(val: unknown): val is DataRoomLike {
  return (
    typeof val === 'object' &&
    val !== null &&
    'on' in val &&
    'off' in val &&
    typeof val.on === 'function' &&
    typeof val.off === 'function'
  );
}

function str(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function cleanSnippet(raw: string, maxLen = 280): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function parseOnBehalfCall(msg: Record<string, unknown>): ParsedLiveAssistantUpdate {
  const contact = str(msg.contactName) || 'the contact';
  const summary = cleanSnippet(str(msg.outcome) || str(msg.summary) || str(msg.outcomeSummary));
  const status = str(msg.status) || 'completed';
  const id = str(msg.callId) || `call:${contact}:${str(msg.timestamp)}`;
  const line = summary
    ? `Your call to ${contact} just finished (${status}): ${summary}`
    : `Your call to ${contact} just finished (${status}).`;
  return {
    eventId: `call_complete:${id}`,
    callbackType: 'call_outcome',
    summary: line,
    contactName: contact,
    priority: 'high',
  };
}

function parseBackgroundResult(msg: Record<string, unknown>): ParsedLiveAssistantUpdate | null {
  const contact = str(msg.contactName);
  const summary = cleanSnippet(str(msg.summary));
  if (!summary) return null;
  const id = str(msg.resultId) || `bg:${summary.slice(0, 32)}`;
  const prefix = contact ? `Update on ${contact}` : 'Background task update';
  return {
    eventId: `bg_result:${id}`,
    callbackType: 'call_outcome',
    summary: `${prefix}: ${summary}`,
    contactName: contact || undefined,
    priority: str(msg.priority) === 'urgent' ? 'high' : 'normal',
  };
}

function parseOutreachMessage(
  type: 'inbound_sms_reply' | 'outreach_outcome',
  msg: Record<string, unknown>
): ParsedLiveAssistantUpdate | null {
  const contact = str(msg.contactName) || str(msg.from) || 'Someone';
  const body = cleanSnippet(str(msg.body) || str(msg.summary));
  if (!body) return null;
  const id = str(msg.messageId) || str(msg.eventId) || `${type}:${contact}:${body.slice(0, 24)}`;
  const line =
    type === 'inbound_sms_reply'
      ? `${contact} just texted back: "${body}"`
      : `Outreach update for ${contact}: ${body}`;
  return {
    eventId: `${type}:${id}`,
    callbackType: 'call_outcome',
    summary: line,
    contactName: contact,
    priority: 'high',
  };
}

/**
 * Parse a LiveKit room data packet into a normalized assistant update, or null if unrelated.
 * Accepts packets sent by Server SDK (`participant === undefined`) or trusted non-self senders.
 */
export function parseLiveAssistantPacket(raw: unknown): ParsedLiveAssistantUpdate | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const msg = raw as Record<string, unknown>;
  const type = str(msg.type);
  if (type === 'on_behalf_call_complete') return parseOnBehalfCall(msg);
  if (type === 'background_result_complete') return parseBackgroundResult(msg);
  if (type === 'inbound_sms_reply' || type === 'outreach_outcome') {
    return parseOutreachMessage(type, msg);
  }
  return null;
}

/**
 * Attach the real-time mid-call assistant update listener to the active LiveKit room.
 * Zero-cost no-op when `LIVE_ASSISTANT_UPDATES` is off.
 */
export function installLiveAssistantUpdates(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  roomOverride?: DataRoomLike
): (() => void) | null {
  if (!liveAssistantUpdatesOn(env)) return null;
  let room: DataRoomLike | null = roomOverride ?? null;
  if (!room) {
    try {
      const { room: ctxRoom } = getJobContext() as { room?: unknown };
      if (isDataRoom(ctxRoom)) room = ctxRoom;
    } catch {
      return null;
    }
  }
  if (!room) return null;

  const seen = new Set<string>();
  const { session, sessionId, userId } = input;
  const targetUser = userId || sessionId;

  const onData = (payload: Uint8Array, participant?: { identity?: string }): void => {
    // Only trust LiveKit Server SDK data packets (participant is undefined); never trust client peers
    if (participant?.identity) return;
    let decoded: unknown;
    try {
      decoded = JSON.parse(new TextDecoder().decode(payload));
    } catch {
      return;
    }
    const update = parseLiveAssistantPacket(decoded);
    if (!update || seen.has(update.eventId)) return;
    seen.add(update.eventId);
    if (seen.size > 128) {
      const first = seen.values().next().value;
      if (first !== undefined) seen.delete(first);
    }

    // Always record into frontier context so Ferni knows even if the spoken alert is cut off
    recordSessionAssistantUpdate(sessionId, update.summary);
    log.info(
      { sessionId, eventId: update.eventId, contactName: update.contactName },
      'LIVE_ASSISTANT_UPDATE_RECEIVED'
    );

    void triggerVoiceCallback({
      type: update.callbackType,
      userId: targetUser,
      message: update.summary,
      priority: update.priority,
      context: { eventId: update.eventId, contactName: update.contactName },
      session,
    });
  };

  room.on('dataReceived', onData);
  const detach = (): void => {
    room?.off('dataReceived', onData);
  };
  input.cleanupFunctions.push(detach);
  return detach;
}

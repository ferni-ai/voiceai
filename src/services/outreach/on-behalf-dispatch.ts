/**
 * The agent-dispatch payload for an on-behalf call, built by whoever places the
 * call and parsed by the agent job that talks on the phone.
 *
 * An on-behalf call has two parties: the requester (our user, who asked for the
 * call) and the person on the line. The requester is kept under `requester` and
 * never as the top-level `userId`/`userName`, because those keys decide the
 * agent session's identity. Putting the requester there made the agent treat
 * the person on the line as our user: their words were saved to the user's
 * memory and the user's profile was loaded into someone else's call.
 *
 * The agent only reports a call back to the requester when the dispatch it
 * received carries a valid `requesterSignature` over the whole payload. Dispatch metadata can reach the agent from
 * paths a caller controls (e.g. the Twilio media-stream bridge), and a forged
 * payload must not be able to push "call results" to someone else's phone.
 *
 * @module services/outreach/on-behalf-dispatch
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { flagOn } from '../../config/env-flag.js';
import type {
  CallObjective,
  CallType,
  OnBehalfCallRequest,
} from '../../tools/domains/telephony/types.js';
import { isMemberIdentity } from '../identity/member-identity.js';
import { liveRoomFor, type LiveRoom } from '../../tools/registry/live-session.js';
import { callingPersonaOf } from '../../tools/domains/telephony/scripts/index.js';

export interface OnBehalfDispatch {
  type: 'on_behalf_call';
  callId: string;
  /** Gives the agent session its own identity for the call (see module doc). */
  session_id: string;
  /** The persona that places the call (CALL_AS_PERSONA): the session loads its voice (metadata-parser.ts). */
  persona_id?: string;
  requester: {
    userId: string;
    name: string;
    timezone: string;
    originalSessionId: string;
    /** The room of the call that asked, for the result's data message (live-session.ts). */
    originalRoomName?: string;
    /** That room's sid, from LiveKit's job for the asking call; signed, so no client sets it. */
    originalRoomSid?: string;
  };
  contact: { name: string; phone: string; relationship?: string };
  purpose: string;
  objective: CallObjective;
  callType: CallType;
  script?: string;
  userPreferences?: unknown;
  /** The missed call this one retries; a retry is never retried. Signed with the rest. */
  retryOf?: string;
  /** How the last calls to this number ended (ON_BEHALF_PRIOR_CALLS); signed with the rest. */
  lastCalls?: LastCall[];
  /** When signDispatch signed it (epoch ms); covered by the signature. */
  signedAt?: number;
  /** HMAC from a trusted dispatcher; see signOnBehalfDispatch. */
  requesterSignature?: string;
}

export type OnBehalfDispatchInput = Omit<OnBehalfDispatch, 'type' | 'session_id'>;

/** The LiveKit room an on-behalf call is dispatched to and runs in. */
export const onBehalfRoom = (callId: string): string => `onbehalf-${callId}`;

export function buildOnBehalfDispatch(input: OnBehalfDispatchInput): OnBehalfDispatch {
  return { type: 'on_behalf_call', session_id: `onbehalf:${input.callId}`, ...input };
}

/** JSON with sorted keys and undefined dropped, so signer and receiver hash the same bytes. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * The key every dispatch is signed and verified with: DISPATCH_SIGNING_SECRET
 * when set, else the LiveKit API secret. LiveKit Cloud agents get an injected
 * LiveKit key that no signer outside the agent holds, so on Cloud a shared
 * DISPATCH_SIGNING_SECRET (on the agents and the server alike) is the only way
 * a signed dispatch verifies. Unset, nothing changes.
 */
export function dispatchSigningSecret(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.DISPATCH_SIGNING_SECRET || env.LIVEKIT_API_SECRET || undefined;
}

/** A key, or every key, a dispatch may verify with. */
export type DispatchSecrets = string | readonly string[] | undefined;

/**
 * Every key a dispatch may verify with: DISPATCH_SIGNING_SECRET, and the
 * LiveKit API secret beside it while signers move over, so agents and the
 * server can get the new key in either order without refusing a call that
 * verifies today.
 */
export function dispatchVerifySecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  return [env.DISPATCH_SIGNING_SECRET, env.LIVEKIT_API_SECRET].filter(
    (s): s is string => typeof s === 'string' && s !== ''
  );
}

function signatureFor(payload: Record<string, unknown>, secret: string): string {
  const { requesterSignature: _omit, ...signed } = payload;
  return createHmac('sha256', secret).update(canonical(signed)).digest('base64url');
}

/**
 * Sign a dispatch the server itself created, over every field, so no part of a
 * signed payload (who hears the result, which room it goes to, what was said
 * about the call) can be changed. Use dispatchSigningSecret(). Any outbound
 * call the server places is signed this way (on-behalf and family check-in).
 *
 * `signedAt` (epoch ms) is stamped in and signed with the rest, so a reader
 * that acts on the payload as an identity claim can refuse a replayed old one
 * (signed-dispatch-identity.ts). verifyOnBehalfDispatch itself does not check it.
 */
export function signDispatch<T extends object>(
  d: T,
  secret: string = dispatchSigningSecret() ?? '',
  signedAt: number = Date.now()
): T & { signedAt: number; requesterSignature: string } {
  if (!secret) throw new Error('No dispatch signing secret: set DISPATCH_SIGNING_SECRET');
  const stamped = { ...d, signedAt };
  return {
    ...stamped,
    requesterSignature: signatureFor(stamped as Record<string, unknown>, secret),
  };
}

export function signOnBehalfDispatch(
  d: OnBehalfDispatch,
  secret: string = dispatchSigningSecret() ?? ''
): OnBehalfDispatch {
  return signDispatch(d, secret);
}

/**
 * True only when the job metadata exactly as dispatched (the raw JSON string)
 * carries a valid signature from a trusted dispatcher using this secret. The
 * one gate for every server-placed outbound call: on-behalf and family check-in.
 */
export function verifyOnBehalfDispatch(
  rawJobMetadata: string | undefined,
  secrets: DispatchSecrets
): boolean {
  const keys = (typeof secrets === 'string' ? [secrets] : (secrets ?? [])).filter(Boolean);
  if (keys.length === 0 || !rawJobMetadata) return false;
  let payload: unknown;
  try {
    payload = JSON.parse(rawJobMetadata);
  } catch {
    return false;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const given = (payload as Record<string, unknown>).requesterSignature;
  if (typeof given !== 'string' || !given) return false;
  const actual = Buffer.from(given);
  return keys.some((key) => {
    const expected = Buffer.from(signatureFor(payload as Record<string, unknown>, key));
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  });
}

/** The requester's room, only when known: no empty key, so a dispatch without one signs as before. */
const roomOf = (room: Partial<LiveRoom> | undefined) => ({
  ...(room?.name ? { originalRoomName: room.name } : {}),
  ...(room?.name && room.sid ? { originalRoomSid: room.sid } : {}),
});

/** The dispatch for a call the orchestrator places from an on-behalf request. */
export function onBehalfDispatchFor(
  callId: string,
  request: OnBehalfCallRequest,
  script?: string
): OnBehalfDispatch {
  return buildOnBehalfDispatch({
    callId,
    requester: {
      userId: request.userId,
      name: request.userName,
      timezone: request.userTimezone,
      originalSessionId: request.originalSessionId,
      // The asking call's own room when it runs here; else what a signed dispatch carried (a retry).
      ...roomOf(
        liveRoomFor(request.originalSessionId) ?? {
          name: request.originalRoomName,
          sid: request.originalRoomSid,
        }
      ),
    },
    contact: {
      name: request.resolvedContact?.name ?? request.contactQuery,
      phone: request.resolvedContact?.phone ?? '',
      relationship: request.resolvedContact?.relationship,
    },
    purpose: request.purpose,
    objective: request.objective,
    callType: request.callType,
    script,
    userPreferences: request.userPreferences,
    retryOf: request.retryOf,
    persona_id: request.callingPersonaId ? callingPersonaOf(request.callingPersonaId) : undefined,
  });
}

/** The on-behalf request a dispatch describes (the inverse of onBehalfDispatchFor). */
export function onBehalfRequestFromDispatch(call: OnBehalfDispatch): OnBehalfCallRequest {
  return {
    contactQuery: call.contact.name,
    resolvedContact: { ...call.contact },
    purpose: call.purpose,
    objective: call.objective,
    callType: call.callType,
    originalSessionId: call.requester.originalSessionId,
    ...roomOf({ name: call.requester.originalRoomName, sid: call.requester.originalRoomSid }),
    userId: call.requester.userId,
    userTimezone: call.requester.timezone,
    userName: call.requester.name,
    recordingConsent: false,
    retryOf: call.retryOf,
    ...(call.persona_id && { callingPersonaId: call.persona_id }),
  };
}

/** The dispatch for a call bridged in from a Twilio media stream's parameters. */
export function onBehalfDispatchFromStream(
  params: Record<string, string | undefined>,
  roomName: string
): OnBehalfDispatch {
  return buildOnBehalfDispatch({
    callId: params.callId || roomName,
    requester: {
      userId: params.userId || 'unknown',
      name: params.userName || 'User',
      timezone: 'UTC',
      originalSessionId: params.sessionId || roomName,
    },
    contact: {
      name: params.recipientName || 'Friend',
      phone: params.phone ?? '',
      relationship: params.relationship || 'contact',
    },
    purpose: params.purpose || 'Check in',
    objective: oneOf(params.objective, OBJECTIVES, 'general'),
    callType: oneOf(params.callType, CALL_TYPES, 'personal'),
  });
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const OBJECTIVES: readonly CallObjective[] = [
  'reschedule',
  'cancel',
  'new_appointment',
  'inquiry',
  'reservation',
  'check_in',
  'deliver_message',
  'general',
];
const CALL_TYPES: readonly CallType[] = ['business', 'personal', 'emergency'];

/** Only a known value reaches the call; anything else gets the default. */
function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : undefined;

/**
 * Read a dispatch payload. Returns null when it can't be reported back to a
 * requester. Also accepts the older shape with a top-level userId/userName, so
 * calls dispatched before a deploy still report back.
 */
export function parseOnBehalfDispatch(metadata: Record<string, unknown>): OnBehalfDispatch | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const requester = asObject(metadata.requester);
  const contact = asObject(metadata.contact);
  const callId = str(metadata.callId);
  const userId = str(requester.userId) || str(metadata.userId);
  if (!callId || !isMemberIdentity(userId)) return null;

  return buildOnBehalfDispatch({
    callId,
    requester: {
      userId,
      name: str(requester.name) || str(metadata.userName) || 'your person',
      timezone: str(requester.timezone) || 'UTC',
      originalSessionId: str(requester.originalSessionId) || str(metadata.originalSessionId),
      ...roomOf({ name: str(requester.originalRoomName), sid: str(requester.originalRoomSid) }),
    },
    contact: {
      name: str(contact.name) || 'them',
      phone: str(contact.phone),
      relationship: str(contact.relationship) || undefined,
    },
    purpose: str(metadata.purpose) || 'a quick call',
    objective: oneOf(metadata.objective, OBJECTIVES, 'general'),
    callType: oneOf(metadata.callType, CALL_TYPES, 'personal'),
    script: str(metadata.script) || undefined,
    retryOf: str(metadata.retryOf) || undefined,
    ...(metadata.persona_id !== undefined && { persona_id: callingPersonaOf(metadata.persona_id) }),
  });
}

/** What a signed dispatch says about the person called and the call, as dispatched. */
interface CallBackground {
  /** As the contact store saved it: a relation ("mom") or only a group ("family", "other"). */
  relationship?: string;
  /** What the requester said about the call beyond its message (call-on-behalf-schema.ts). */
  additionalContext?: string;
}

/**
 * The call's background from the job metadata exactly as dispatched
 * (ON_BEHALF_FULL_CONTEXT). The caller checks the signature first: room
 * metadata merged into the parsed object is not signed. It is read here, not
 * kept by parseOnBehalfDispatch, so the call state built from the parsed
 * dispatch does not start holding the user's words. Non-strings are ignored.
 */
export function callBackgroundOf(rawJobMetadata: string): CallBackground {
  const signed = signedObjectOf(rawJobMetadata);
  const relationship = str(asObject(signed.contact).relationship);
  const { additionalContext } = preferencesIn(signed);
  return {
    ...(relationship ? { relationship } : {}),
    ...(additionalContext ? { additionalContext } : {}),
  };
}

const signedObjectOf = (raw: string): Record<string, unknown> => {
  try {
    return asObject(JSON.parse(raw));
  } catch {
    return {};
  }
};

/** What the requester said about the call (call-on-behalf-schema.ts userPreferences), as signed. */
export interface CallPreferences {
  additionalContext?: string;
  preferredTimes?: string[];
  constraints?: string[];
}

/** The ONE reader of a signed dispatch's userPreferences (callBackgroundOf, callPreferencesOf). */
function preferencesIn(signed: Record<string, unknown>): CallPreferences {
  const said = asObject(signed.userPreferences);
  const additionalContext = str(said.additionalContext);
  const preferredTimes = strings(said.preferredTimes);
  const constraints = strings(said.constraints);
  return {
    ...(additionalContext ? { additionalContext } : {}),
    ...(preferredTimes?.length ? { preferredTimes } : {}),
    ...(constraints?.length ? { constraints } : {}),
  };
}

/**
 * The requester's own words about the call, from a dispatch exactly as signed, for its retry
 * (CALL_RETRY_ASKS_FIRST, owner 2026-11-26: the retry carries the first call's whole reason).
 * The caller checks the signature first. Like callBackgroundOf, read here and never kept by
 * parseOnBehalfDispatch (#4497). Non-strings are ignored.
 */
export function callPreferencesOf(rawJobMetadata: string): CallPreferences {
  return preferencesIn(signedObjectOf(rawJobMetadata));
}

/** How an earlier call to the same number ended, as the next call may know it. */
export type LastCallStatus = 'answered' | 'voicemail' | 'no_answer';
const LAST_CALL_STATUSES: readonly LastCallStatus[] = ['answered', 'voicemail', 'no_answer'];

/**
 * One earlier call to the same number (ON_BEHALF_PRIOR_CALLS). The owner's decision
 * (2026-11-29) is the whole contract: when it was, how it ended, whether a voicemail was
 * left, and what the requester asked Ferni to pass on or ask. Never anything the person
 * called said, and never a contact note.
 */
export interface LastCall {
  at: number;
  status: LastCallStatus;
  voicemailLeft?: true;
  /** The requester's own words for that call, one line, capped. */
  ownerPurpose?: string;
}

/** The most earlier calls a dispatch carries. */
export const MAX_LAST_CALLS = 2;
const OWNER_PURPOSE_MAX_CHARS = 160;

/**
 * The one allowlist a LastCall is built through, by the server from a stored result
 * (prior-calls.ts) and by the agent from a signed dispatch (priorCallsIn): these four
 * fields, each checked, and nothing else. Undefined when the time or status is not one.
 */
export function lastCallFrom(fields: {
  at: unknown;
  status: unknown;
  voicemailLeft: unknown;
  ownerPurpose: unknown;
}): LastCall | undefined {
  const status = LAST_CALL_STATUSES.find((s) => s === fields.status);
  const at = typeof fields.at === 'number' && Number.isFinite(fields.at) ? fields.at : 0;
  if (!status || at <= 0) return undefined;
  const purpose = str(fields.ownerPurpose).replace(/\s+/g, ' ').trim();
  const left = status === 'voicemail' && fields.voicemailLeft === true;
  return {
    at,
    status,
    ...(left && { voicemailLeft: true as const }),
    ...(purpose && { ownerPurpose: purpose.slice(0, OWNER_PURPOSE_MAX_CHARS) }),
  };
}

/**
 * The earlier calls a dispatch carries (ON_BEHALF_PRIOR_CALLS), from the job metadata exactly
 * as dispatched, each rebuilt through lastCallFrom, and the requester's zone to say their days
 * in. The caller checks the signature first: room metadata merged into the parsed object is not
 * signed. Like callBackgroundOf, read here and never kept by parseOnBehalfDispatch.
 */
export function priorCallsIn(rawJobMetadata: string): { lastCalls: LastCall[]; timezone: string } {
  const signed = signedObjectOf(rawJobMetadata);
  const listed: unknown[] = Array.isArray(signed.lastCalls) ? signed.lastCalls : [];
  const lastCalls = listed.slice(0, MAX_LAST_CALLS).flatMap((entry) => {
    const c = asObject(entry);
    const call = lastCallFrom({
      at: c.at,
      status: c.status,
      voicemailLeft: c.voicemailLeft,
      ownerPurpose: c.ownerPurpose,
    });
    return call ? [call] : [];
  });
  return { lastCalls, timezone: str(asObject(signed.requester).timezone) || 'UTC' };
}

/** How long this process keeps a verified call: call-retry.ts's dispatches, and its words below. */
export const VERIFIED_CALL_TTL_MS = 24 * 60 * 60 * 1000;

// The verified first call's preferences, by callId, from job start until its retry decision
// (call-retry.ts takes them, once). The parsed call state never holds them; this keeps only
// them, only with the retry asking first, for at most VERIFIED_CALL_TTL_MS and at most
// MAX_KEPT_CALLS calls (the oldest goes first).
const retryPreferences = new Map<string, { said: CallPreferences; at: number }>();
const MAX_KEPT_CALLS = 100;

/**
 * Keep a verified call's preferences for its retry (metadata-parser.ts, after the signature
 * checked out). Nothing is kept unless CALL_FOLLOWTHROUGH and CALL_RETRY_ASKS_FIRST are on.
 */
export function keepPreferencesForRetry(callId: string, signedRaw: string | undefined): void {
  if (!signedRaw || !flagOn('CALL_FOLLOWTHROUGH') || !flagOn('CALL_RETRY_ASKS_FIRST')) return;
  const now = Date.now();
  for (const [id, kept] of retryPreferences) {
    if (now - kept.at > VERIFIED_CALL_TTL_MS) retryPreferences.delete(id);
  }
  retryPreferences.delete(callId);
  const said = callPreferencesOf(signedRaw);
  if (Object.keys(said).length === 0) return;
  if (retryPreferences.size >= MAX_KEPT_CALLS) {
    const oldest = retryPreferences.keys().next().value;
    if (oldest !== undefined) retryPreferences.delete(oldest);
  }
  retryPreferences.set(callId, { said, at: now });
}

/** Take the preferences kept for this call's retry: they are gone after. Empty when none. */
export function takePreferencesForRetry(callId: string): CallPreferences {
  const kept = retryPreferences.get(callId);
  retryPreferences.delete(callId);
  return kept && Date.now() - kept.at <= VERIFIED_CALL_TTL_MS ? kept.said : {};
}

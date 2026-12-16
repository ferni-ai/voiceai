/**
 * Live outbound calling bridge for Concierge business outreach (`CONCIERGE_LIVE_CALLS`).
 *
 * Pure L3 port: zero Firestore or vendor SDK imports. The L3/L5 `OnBehalfCallOrchestrator`
 * registers its live initiator here so Concierge tools and `PhoneCaller` can dial real
 * businesses over LiveKit SIP / Twilio once `CONCIERGE_LIVE_CALLS=on`, while keeping
 * flag-off behavior 100% honest (`CONCIERGE_CANT_CALL`).
 *
 * Enforces caller account checks, crisis/minor-care holds, E.164 phone validation,
 * fail-closed consent checks, and sanitized user-facing error copy.
 *
 * @module services/concierge/outreach/live-call-bridge
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { ownerRefusal } from '../../../utils/consent-port.js';
import { crisisMemoryHeld } from '../../../utils/crisis-memory-hold.js';
import { writeHeld } from '../../../utils/minor-care.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { namesNoAccount } from '../../../utils/synthetic-user.js';
import type { ConciergeDomain } from '../types.js';

const log = createLogger({ module: 'concierge-live-bridge' });
const E164_RE = /^\+[1-9]\d{6,14}$/;

export interface ConciergeCallRequest {
  readonly userId: string;
  readonly sessionId?: string;
  readonly userName?: string;
  readonly userTimezone?: string;
  readonly businessName: string;
  readonly phoneNumber: string;
  readonly domain: ConciergeDomain;
  readonly purpose: string;
  readonly details?: string;
}

export interface ConciergeLiveCallOutcome {
  readonly ok: boolean;
  readonly callId?: string;
  readonly status?: string;
  readonly reason?:
    | 'flag_off'
    | 'no_account'
    | 'crisis_hold'
    | 'missing_phone'
    | 'invalid_phone'
    | 'consent_refused'
    | 'consent_error'
    | 'no_initiator'
    | 'failed';
  readonly message: string;
}

type ConciergeCallInitiator = (req: ConciergeCallRequest) => Promise<{
  readonly callId: string;
  readonly status: string;
}>;

let liveInitiator: ConciergeCallInitiator | null = null;

export function registerConciergeCallInitiator(fn: ConciergeCallInitiator | null): void {
  liveInitiator = fn;
}

export function isConciergeLiveCallsEnabled(env: Env = process.env): boolean {
  return flagOn('CONCIERGE_LIVE_CALLS', env);
}

const CRISIS_HOLD_MESSAGE =
  "I can't place calls right now — let's stay focused on keeping you safe.";

export async function placeConciergeBusinessCall(
  req: ConciergeCallRequest,
  env: Env = process.env
): Promise<ConciergeLiveCallOutcome> {
  if (!isConciergeLiveCallsEnabled(env)) {
    return { ok: false, reason: 'flag_off', message: 'CONCIERGE_LIVE_CALLS is off.' };
  }
  if (!req.userId || namesNoAccount(req.userId)) {
    return {
      ok: false,
      reason: 'no_account',
      message: "Nothing was sent: I can only reach out to people for you once I know it's you.",
    };
  }
  if (crisisMemoryHeld(req.sessionId) || writeHeld(req.userId, req.sessionId)) {
    return { ok: false, reason: 'crisis_hold', message: CRISIS_HOLD_MESSAGE };
  }
  const rawPhone = req.phoneNumber.trim();
  if (!rawPhone) {
    return {
      ok: false,
      reason: 'missing_phone',
      message: `I need a phone number for ${req.businessName} before I can place the call. What number should I dial?`,
    };
  }
  const phone = rawPhone.replace(/[\s().-]/g, '');
  if (!E164_RE.test(phone)) {
    return {
      ok: false,
      reason: 'invalid_phone',
      message: `That phone number for ${req.businessName} doesn't look dialable. Could you share the full number with country code?`,
    };
  }
  let refused: string | null;
  try {
    refused = await ownerRefusal(req.userId, phone, 'call');
  } catch (err) {
    log.warn({ userId: req.userId, error: String(err) }, 'Consent check failed; failing closed');
    return {
      ok: false,
      reason: 'consent_error',
      message: `I couldn't verify calling permission for ${req.businessName} right now, so I didn't place the call.`,
    };
  }
  if (refused) {
    return {
      ok: false,
      reason: 'consent_refused',
      message: `I can't call ${req.businessName}: ${refused}`,
    };
  }
  if (!liveInitiator) {
    return {
      ok: false,
      reason: 'no_initiator',
      message: `Live business calling isn't wired on this worker yet, so I haven't dialed ${req.businessName}.`,
    };
  }
  try {
    const started = await liveInitiator({ ...req, phoneNumber: phone });
    log.info(
      { userId: req.userId, domain: req.domain, callId: started.callId, status: started.status },
      'Dispatched live concierge business call'
    );
    return {
      ok: true,
      callId: started.callId,
      status: started.status,
      message: `I'm calling ${req.businessName} now. I'll let you know as soon as they answer.`,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'ConciergeCrisisHoldError') {
      return { ok: false, reason: 'crisis_hold', message: CRISIS_HOLD_MESSAGE };
    }
    log.error({ error: String(err), domain: req.domain }, 'Live concierge call dispatch failed');
    return {
      ok: false,
      reason: 'failed',
      message: `I couldn't place the call to ${req.businessName} right now. Please try again in a moment.`,
    };
  }
}

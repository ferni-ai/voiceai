/**
 * Live outbound calling bridge for Concierge business outreach (`CONCIERGE_LIVE_CALLS`).
 *
 * Pure L3 port: zero Firestore or vendor SDK imports. The L3/L5 `OnBehalfCallOrchestrator`
 * registers its live initiator here so Concierge tools and `PhoneCaller` can dial real
 * businesses over LiveKit SIP / Twilio once `CONCIERGE_LIVE_CALLS=on`, while keeping
 * flag-off behavior 100% honest (`CONCIERGE_CANT_CALL`).
 *
 * Enforces caller account checks, crisis/minor-care holds (waiting boundedly for in-flight
 * crisis reads with neutral wording), strict US/CA dialable E.164 validation (blocking
 * premium 900/976, N11, and non-US/CA numbers), fail-closed consent checks, honest deferral
 * replies, and sanitized user-facing error copy.
 *
 * @module services/concierge/outreach/live-call-bridge
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { ownerRefusal } from '../../../utils/consent-port.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { namesNoAccount } from '../../../utils/synthetic-user.js';
import { writeHold } from '../../../utils/write-hold.js';
import type { ConciergeDomain } from '../types.js';

const log = createLogger({ module: 'concierge-live-bridge' });
const US_CA_E164_RE = /^\+1([2-9]\d{2})([2-9]\d{2})\d{4}$/;
const PREMIUM_CODES = new Set(['900', '976']);
const N11_RE = /^[2-9]11$/;

const HOLD_MESSAGE = "I can't place that call right now. Let's hold off for a moment.";

const CONSENT_COPY: Readonly<Record<string, string>> = {
  'opted-out': 'they asked not to get calls from me',
  'needs-consent': "they haven't said yes to calls from me yet",
  unverifiable: "I couldn't confirm calling permission for that number right now",
};

function normalizeDialableUsCaPhone(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s().-]/g, '');
  const match = US_CA_E164_RE.exec(cleaned);
  if (!match) return null;
  const [, area, exchange] = match;
  if (PREMIUM_CODES.has(area) || PREMIUM_CODES.has(exchange)) return null;
  if (N11_RE.test(area) || N11_RE.test(exchange)) return null;
  return cleaned;
}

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

function errorNameOf(err: unknown): string {
  return err instanceof Error ? err.name : 'UnknownError';
}

async function waitForContentHold(
  ownerId: string,
  sessionId: string | undefined,
  timeoutMs: number
): Promise<'open' | 'held'> {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  const check = async (): Promise<'open' | 'held'> => {
    const state = writeHold({ ownerId, sessionId, kind: 'content' });
    if (state !== 'pending') return state;
    if (Date.now() >= deadline) return 'held';
    await new Promise<void>((resolve) => {
      setTimeout(resolve, Math.min(15, Math.max(1, deadline - Date.now())));
    });
    return check();
  };
  return check();
}

export async function placeConciergeBusinessCall(
  req: ConciergeCallRequest,
  env: Env = process.env,
  holdTimeoutMs = 500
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
  const holdState = await waitForContentHold(req.userId, req.sessionId, holdTimeoutMs);
  if (holdState !== 'open') {
    return { ok: false, reason: 'crisis_hold', message: HOLD_MESSAGE };
  }
  const rawPhone = req.phoneNumber.trim();
  if (!rawPhone) {
    return {
      ok: false,
      reason: 'missing_phone',
      message: `I need a phone number for ${req.businessName} before I can place the call. What number should I dial?`,
    };
  }
  const phone = normalizeDialableUsCaPhone(rawPhone);
  if (!phone) {
    return {
      ok: false,
      reason: 'invalid_phone',
      message: `That phone number for ${req.businessName} isn't one I can dial. Could you share a standard US or Canadian number?`,
    };
  }
  let refused: string | null;
  try {
    refused = await ownerRefusal(req.userId, phone, 'call');
  } catch (err) {
    log.warn(
      { userId: req.userId, errorName: errorNameOf(err), reason: 'consent_error' },
      'Consent check failed; failing closed'
    );
    return {
      ok: false,
      reason: 'consent_error',
      message: `I couldn't verify calling permission for ${req.businessName} right now, so I didn't place the call.`,
    };
  }
  if (refused) {
    const humanReason = CONSENT_COPY[refused] ?? "I don't have permission to dial that number";
    return {
      ok: false,
      reason: 'consent_refused',
      message: `I can't call ${req.businessName} because ${humanReason}.`,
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
    const deferred = started.status === 'deferred' || started.callId.startsWith('deferred_');
    log.info(
      {
        userId: req.userId,
        domain: req.domain,
        callId: started.callId,
        status: deferred ? 'deferred' : started.status,
      },
      'Dispatched live concierge business call'
    );
    if (deferred) {
      return {
        ok: true,
        callId: started.callId,
        status: 'deferred',
        message: `It's outside calling hours right now, so I've queued the call to ${req.businessName} for the next open calling window instead of dialing now.`,
      };
    }
    return {
      ok: true,
      callId: started.callId,
      status: started.status,
      message: `I'm calling ${req.businessName} now. I'll let you know as soon as they answer.`,
    };
  } catch (err) {
    const errorName = errorNameOf(err);
    if (errorName === 'ConciergeCrisisHoldError') {
      return { ok: false, reason: 'crisis_hold', message: HOLD_MESSAGE };
    }
    if (errorName === 'ConciergeInvalidPhoneError') {
      return {
        ok: false,
        reason: 'invalid_phone',
        message: `That phone number for ${req.businessName} isn't one I can dial. Could you share a standard US or Canadian number?`,
      };
    }
    log.error(
      { errorName, reason: 'dispatch_failed', domain: req.domain },
      'Live concierge call dispatch failed'
    );
    return {
      ok: false,
      reason: 'failed',
      message: `I couldn't place the call to ${req.businessName} right now. Please try again in a moment.`,
    };
  }
}

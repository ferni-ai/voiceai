/**
 * Live outbound calling bridge for Concierge business outreach (`CONCIERGE_LIVE_CALLS`).
 *
 * Pure L3 port: zero Firestore or vendor SDK imports. The L3/L5 `OnBehalfCallOrchestrator`
 * registers its live initiator here so Concierge tools and `PhoneCaller` can dial real
 * businesses over LiveKit SIP / Twilio once `CONCIERGE_LIVE_CALLS=on`, while keeping
 * flag-off behavior 100% honest (`CONCIERGE_CANT_CALL`).
 *
 * @module services/concierge/outreach/live-call-bridge
 */

import { flagOn, type Env } from '../../../config/env-flag.js';
import { ownerRefusal } from '../../../utils/consent-port.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { ConciergeDomain } from '../types.js';

const log = createLogger({ module: 'concierge-live-bridge' });

export interface ConciergeCallRequest {
  readonly userId: string;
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
  readonly reason?: 'flag_off' | 'missing_phone' | 'consent_refused' | 'no_initiator' | 'failed';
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

export async function placeConciergeBusinessCall(
  req: ConciergeCallRequest,
  env: Env = process.env
): Promise<ConciergeLiveCallOutcome> {
  if (!isConciergeLiveCallsEnabled(env)) {
    return { ok: false, reason: 'flag_off', message: 'CONCIERGE_LIVE_CALLS is off.' };
  }
  const phone = req.phoneNumber.trim();
  if (!phone) {
    return {
      ok: false,
      reason: 'missing_phone',
      message: `I need a phone number for ${req.businessName} before I can place the call. What number should I dial?`,
    };
  }
  const refused = await ownerRefusal(req.userId, phone, 'call').catch(() => null);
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
      message: `I'm calling ${req.businessName} now (${started.status}, call ID ${started.callId}). I'll let you know as soon as they answer.`,
    };
  } catch (err) {
    log.error({ error: String(err), domain: req.domain }, 'Live concierge call dispatch failed');
    return {
      ok: false,
      reason: 'failed',
      message: `I couldn't place the call to ${req.businessName} right now (${err instanceof Error ? err.message : String(err)}).`,
    };
  }
}

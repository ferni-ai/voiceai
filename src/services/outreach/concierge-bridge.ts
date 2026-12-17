/**
 * Wires `OnBehalfCallOrchestrator` into the Concierge live-call port.
 *
 * Enforces active-session and owner-level crisis/care holds (`waitWriteHold`),
 * strict US/CA number normalization (`toUsCaE164`), and `checkCallCompliance`
 * before initiating any business call, and reports quiet-hour deferrals honestly.
 *
 * @module services/outreach/concierge-bridge
 */

import {
  checkCallCompliance,
  type OnBehalfCallRequest,
} from '../../tools/domains/telephony/index.js';
import { writeHold } from '../../utils/write-hold.js';
import { registerConciergeCallInitiator } from '../concierge/index.js';
import { requesterNameNow } from './deferred-calls.js';
import { toUsCaE164 } from './us-ca-numbers.js';

function namedError(name: string, message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

async function waitForContentHold(
  ownerId: string,
  sessionId: string | undefined,
  timeoutMs = 500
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

export function bindConciergeCallBridge(
  initiateCall: (req: OnBehalfCallRequest) => Promise<string>
): void {
  registerConciergeCallInitiator(async (req) => {
    const sessionId = req.sessionId?.trim() ?? '';
    const holdState = await waitForContentHold(req.userId, sessionId || undefined);
    if (holdState !== 'open') {
      throw namedError('ConciergeCrisisHoldError', 'Call blocked by active hold');
    }
    const dialablePhone = toUsCaE164(req.phoneNumber);
    if (!dialablePhone) {
      throw namedError('ConciergeInvalidPhoneError', 'Phone number is not a dialable US/CA number');
    }
    const userName = req.userName ?? (await requesterNameNow(req.userId, 'the caller'));
    const callRequest: OnBehalfCallRequest = {
      contactQuery: req.businessName,
      resolvedContact: {
        name: req.businessName,
        phone: dialablePhone,
        relationship: req.domain,
      },
      purpose: req.purpose,
      objective:
        req.domain === 'restaurant'
          ? 'reservation'
          : req.domain === 'healthcare'
            ? 'new_appointment'
            : 'inquiry',
      callType: 'business',
      originalSessionId: sessionId,
      userId: req.userId,
      userTimezone: req.userTimezone ?? '',
      userName,
      recordingConsent: false,
      ...(req.details ? { userPreferences: { additionalContext: req.details } } : {}),
    };
    const compliance = checkCallCompliance(callRequest);
    if (!compliance.passed) {
      throw namedError('ConciergeInvalidPhoneError', 'Call blocked by compliance rules');
    }
    const callId = await initiateCall(callRequest);
    return { callId, status: callId.startsWith('deferred_') ? 'deferred' : 'initiating' };
  });
}

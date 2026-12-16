/**
 * Wires `OnBehalfCallOrchestrator` into the Concierge live-call port.
 *
 * Enforces active-session crisis holds (`crisisRiskThisCall`, `crisisMemoryHeld`,
 * `writeHeld`) before initiating any business call and forwards the caller's real
 * `sessionId` so downstream live-report and crisis watches stay bound to the call.
 *
 * @module services/outreach/concierge-bridge
 */

import type { OnBehalfCallRequest } from '../../tools/domains/telephony/index.js';
import { crisisMemoryHeld } from '../../utils/crisis-memory-hold.js';
import { writeHeld } from '../../utils/minor-care.js';
import { registerConciergeCallInitiator } from '../concierge/index.js';
import { crisisRiskThisCall } from '../safety/index.js';
import { requesterNameNow } from './deferred-calls.js';

function crisisHoldError(): Error {
  const err = new Error('Call blocked by active crisis or care hold');
  err.name = 'ConciergeCrisisHoldError';
  return err;
}

export function bindConciergeCallBridge(
  initiateCall: (req: OnBehalfCallRequest) => Promise<string>
): void {
  registerConciergeCallInitiator(async (req) => {
    const sessionId = req.sessionId?.trim() ?? '';
    if (
      (sessionId && crisisRiskThisCall(sessionId)) ||
      crisisMemoryHeld(sessionId || undefined) ||
      writeHeld(req.userId, sessionId || undefined)
    ) {
      throw crisisHoldError();
    }
    const userName = req.userName ?? (await requesterNameNow(req.userId, 'the caller'));
    const callId = await initiateCall({
      contactQuery: req.businessName,
      resolvedContact: {
        name: req.businessName,
        phone: req.phoneNumber,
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
    });
    return { callId, status: 'initiating' };
  });
}

/**
 * Wires `OnBehalfCallOrchestrator` into the Concierge live-call port.
 *
 * @module services/outreach/concierge-bridge
 */

import type { OnBehalfCallRequest } from '../../tools/domains/telephony/index.js';
import { registerConciergeCallInitiator } from '../concierge/index.js';

export function bindConciergeCallBridge(
  initiateCall: (req: OnBehalfCallRequest) => Promise<string>
): void {
  registerConciergeCallInitiator(async (req) => {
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
      originalSessionId: `concierge_${Date.now()}`,
      userId: req.userId,
      userTimezone: 'UTC',
      userName: 'the caller',
      recordingConsent: false,
      ...(req.details ? { userPreferences: { additionalContext: req.details } } : {}),
    });
    return { callId, status: 'initiating' };
  });
}

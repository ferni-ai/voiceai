/**
 * Cross-layer facade for ActionGate-wrapped outbound gateways.
 *
 * Allows L3/L1 modules to route outbound SMS, email, SIP, and Twilio calls through
 * `src/services/outreach/delivery/index.ts` without introducing upward layer imports.
 *
 * @module services/gated-outbound
 */

export {
  dialGatedSipParticipant,
  getAppEmailTransportInfo,
  initiateGatedTwilioCall,
  isEmailDeliveryAvailable,
  isTwilioSmsConfigured,
  sendGatedAppEmail,
  sendGatedEmail,
  sendGatedTwilioMessage,
  sendGatedVerificationCode,
} from './outreach/delivery/index.js';

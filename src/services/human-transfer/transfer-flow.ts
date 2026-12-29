/**
 * Transfer Flow Orchestrator
 *
 * > "Better than human means connecting you with the right human."
 *
 * Which services fit an escalation, and how to ask before pointing someone to one. Ferni hands
 * no one over live: he gives the numbers and the person dials.
 *
 * @module services/human-transfer/transfer-flow
 */

import { classifyEscalation, detectCrisisSignals } from './escalation-classifier.js';
import type { EscalationType, EscalationDecision, CrisisService } from './types.js';

// ============================================================================
// CRISIS SERVICES DATABASE
// ============================================================================

const CRISIS_SERVICES: Record<string, CrisisService> = {
  '988': {
    name: '988 Suicide & Crisis Lifeline',
    phone: '988',
    sms: '988',
    chat: 'https://988lifeline.org/chat/',
    available: '24/7',
    description: 'Free, confidential support for people in distress',
    specialization: ['suicide', 'crisis', 'mental-health'],
  },
  'crisis-text': {
    name: 'Crisis Text Line',
    sms: 'HOME to 741741',
    available: '24/7',
    description: 'Free crisis counseling via text',
    specialization: ['crisis', 'mental-health', 'text-preferred'],
  },
  'dv-hotline': {
    name: 'National Domestic Violence Hotline',
    phone: '1-800-799-7233',
    sms: 'START to 88788',
    chat: 'https://www.thehotline.org/get-help/',
    available: '24/7',
    description: 'Support for domestic violence survivors',
    specialization: ['domestic-violence', 'safety-planning'],
  },
  samhsa: {
    name: 'SAMHSA National Helpline',
    phone: '1-800-662-4357',
    available: '24/7, 365 days',
    description: 'Free treatment referrals and information',
    specialization: ['substance-abuse', 'addiction', 'treatment-referral'],
  },
  trevor: {
    name: 'Trevor Project',
    phone: '1-866-488-7386',
    sms: 'START to 678-678',
    chat: 'https://www.thetrevorproject.org/get-help/',
    available: '24/7',
    description: 'Crisis intervention for LGBTQ+ young people',
    specialization: ['lgbtq', 'youth', 'crisis'],
  },
  veterans: {
    name: 'Veterans Crisis Line',
    phone: '988, then press 1',
    sms: '838255',
    chat: 'https://www.veteranscrisisline.net/get-help-now/chat/',
    available: '24/7',
    description: 'Support for veterans and their families',
    specialization: ['veterans', 'military', 'crisis'],
  },
  '211': {
    name: '211',
    phone: '211',
    url: 'https://www.211.org/',
    available: '24/7 in most areas',
    description: 'Connect to local services for housing, food, utilities',
    specialization: ['financial', 'housing', 'food', 'utilities'],
  },
};

// ============================================================================
// TRANSFER FLOW
// ============================================================================

/**
 * Evaluate if transfer is needed based on conversation
 */
export function evaluateTransferNeed(transcript: string): EscalationDecision {
  const signals = detectCrisisSignals(transcript);
  return classifyEscalation(signals);
}

/**
 * Get available services for an escalation type
 */
export function getAvailableServices(escalationType: EscalationType): CrisisService[] {
  switch (escalationType) {
    case 'crisis_immediate':
    case 'crisis_support':
      return [CRISIS_SERVICES['988'], CRISIS_SERVICES['crisis-text']];
    case 'therapy':
    case 'psychiatry':
      return [CRISIS_SERVICES['988'], CRISIS_SERVICES['samhsa']];
    default:
      return [CRISIS_SERVICES['211']];
  }
}

// ============================================================================
// CONSENT HANDLING
// ============================================================================

/**
 * Generate consent request message
 */
export function generateConsentRequest(decision: EscalationDecision): string {
  if (decision.type === 'crisis_immediate') {
    return `I'd like to connect you with crisis support. Would that be okay?`;
  }

  if (decision.type === 'therapy' || decision.type === 'psychiatry') {
    return `I think talking to a therapist could really help with what you're going through. 

I can share a brief summary of what we've discussed to help them understand - or I can just point you to resources and you can share what feels right.

What would you prefer?
- **Share a summary** - So they have context and you don't have to repeat yourself
- **Just the basics** - Topics only, no details
- **Nothing** - I'll just give you the resources`;
  }

  return `Would you like me to help connect you with someone who specializes in this?`;
}

// ============================================================================
// EXPORTS
// ============================================================================

export const transferFlow = {
  evaluateTransferNeed,
  getAvailableServices,
  generateConsentRequest,
};

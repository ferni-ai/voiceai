import type { FlagSpec } from '../flag-spec.js';

// On: a personal call Ferni places for a user says why the user asked, after the fixed AI disclosure (services/outreach/opener-reason.ts). A check-in keeps "Sam asked me to check in on you"; a message or a general call says "Sam asked me to give you a call", and a short thank-you or birthday wish to someone greeted by name leads with it ("Sam wanted me to say thanks for breakfast"). The disclosure half, business, healthcare and restaurant calls, family check-ins and every other objective keep main's words. Off: main's opener, byte for byte.
export const OPENER_SAYS_THE_REASON = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-02-27',
  issue: '#4470',
  context:
    'Keep if openers of message and thank-you calls stop saying "check in on you" with no rise in hang-ups in the first turn; the same sentence is the reply to "Hello?" under CALL_OPENING_AMD and what a silent pickup hears.',
} as const satisfies FlagSpec;

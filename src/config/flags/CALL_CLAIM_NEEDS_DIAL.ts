import type { FlagSpec } from '../flag-spec.js';

// on: a call claimed done or under way ("Placing that call to your mom right now", "I'm getting that call sorted out") stands only on a call that ran, and a NOT SENT YET result since the caller spoke cancels their yes (call-claim-truth.ts). The Director sees a NOT SENT YET result as not sent, and a note saying a call is under way is dropped (director-guard.ts). Prod call 2026-12-28 (#6432). Off: exactly as before.
export const CALL_CLAIM_NEEDS_DIAL = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6432',
} as const satisfies FlagSpec;

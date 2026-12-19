import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/vibe/epistemic-certificate for proof-carrying advice certificates and rolling domain Brier self-audits. Off: returns false with byte-identical off behavior.
export const BEYOND2030_EPISTEMIC_CERTIFICATES = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Beyond-2030 B6: Proof-carrying advice epistemic certificates enforcing causal identification confidence ceilings, verifiable evidence spans, and rolling domain Brier calibration audits.',
} as const satisfies FlagSpec;

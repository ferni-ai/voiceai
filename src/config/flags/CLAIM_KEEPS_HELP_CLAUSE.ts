import type { FlagSpec } from '../flag-spec.js';

// on: when the action-claim guard drops a false claim, a 911 or 988 clause in the same sentence goes out after the honest line, instead of being dropped with the claim (claim-keeps-help.ts, #6466). Off: exactly as before.
export const CLAIM_KEEPS_HELP_CLAUSE = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6466',
} as const satisfies FlagSpec;

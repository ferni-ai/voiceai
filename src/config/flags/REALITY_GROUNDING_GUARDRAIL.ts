import type { FlagSpec } from '../flag-spec.js';

// on: calm grounding notes on unshared-reality spirals, and voices commanding harm read as the
// caller's own explicit crisis (crisis-own-raises.ts), so the turn gets the 988 script.
export const REALITY_GROUNDING_GUARDRAIL = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5971',
} as const satisfies FlagSpec;

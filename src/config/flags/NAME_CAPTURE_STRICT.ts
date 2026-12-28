import type { FlagSpec } from '../flag-spec.js';

// on: every writer of the caller's name takes it from utils/caller-name.ts (capitalised, not a stopword or teammate)
export const NAME_CAPTURE_STRICT = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// unverified phone callers: hashed number → first name + one-line summary, 30 days (returning-caller.ts)
export const RETURNING_CALLER = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: the greeting may say once that it's been three months, a year, since the first call (friendship-anniversary.ts)
export const FRIEND_CELEBRATIONS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: at call start, ask once about a date the caller told us (dates/recall.ts; needs DATES_THAT_MATTER)
export const FRIEND_FOLLOWUPS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

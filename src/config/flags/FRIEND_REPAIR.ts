import type { FlagSpec } from '../flag-spec.js';

// on: a fact the caller corrects is kept with its words and the old fact retired; next call recalls it (friend-repair.ts)
export const FRIEND_REPAIR = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

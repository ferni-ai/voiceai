import type { FlagSpec } from '../flag-spec.js';

// streaks count days from the summaries subcollection (up to 400 reads per profile load)
export const STREAK_FROM_SUMMARIES = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

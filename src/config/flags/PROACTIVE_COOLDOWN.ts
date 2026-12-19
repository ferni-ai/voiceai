import type { FlagSpec } from '../flag-spec.js';

// at most one check-in per commitment every 3 days, kept across calls (superhuman/commitment-checkin-cooldown.ts)
export const PROACTIVE_COOLDOWN = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

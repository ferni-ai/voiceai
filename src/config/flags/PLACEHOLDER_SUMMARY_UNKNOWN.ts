import type { FlagSpec } from '../flag-spec.js';

// a placeholder last summary is told as unknown, not as a topic (services/session/placeholder-summary.ts)
export const PLACEHOLDER_SUMMARY_UNKNOWN = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

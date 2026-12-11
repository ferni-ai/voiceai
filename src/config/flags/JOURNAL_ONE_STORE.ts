import type { FlagSpec } from '../flag-spec.js';

// every journal surface reads and writes bogle_users/{uid}/journal (old twin arrays merged in)
export const JOURNAL_ONE_STORE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: a fact holding a code, password or PIN the caller said aloud is not stored (memory/spoken-credential.ts)
export const SPOKEN_CREDENTIAL_FILTER = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

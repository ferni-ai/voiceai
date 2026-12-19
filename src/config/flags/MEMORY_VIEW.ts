import type { FlagSpec } from '../flag-spec.js';

// on: the caller can see, forget and correct what Ferni knows (/api/memories/remembered).
// Turn on with the web app's switch for the view that calls it: VITE_MEMORY_CONTROL, or the
// memory view (VITE_MEMORY_VIEW / localStorage ferni:flag:memory-view, web known.ts).
export const MEMORY_VIEW = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on (per person: their cohort value beats the env, read after the call by the facts dual write): Ferni keeps facts about people as bi-temporal records (bogle_users/{uid}/facts): the memory writer adds, supersedes, confirms and forgets them, facts-store.ts reads them; off = nothing is written or read.
export const MEMORY_FACTS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

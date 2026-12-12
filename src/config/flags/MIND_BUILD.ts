import type { FlagSpec } from '../flag-spec.js';

// On: the between-calls mind may build its canonical world model (entities, threads, brief) for a user.
// Nothing calls it yet. PR 1: mind/names.ts canonicalSubjectKey is subjectKeyOf exactly while off.
// Design: between-calls mind, 2026-10-25, section 1.
export const MIND_BUILD = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

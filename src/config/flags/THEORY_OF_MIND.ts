import type { FlagSpec } from '../flag-spec.js';

export const THEORY_OF_MIND = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#1471',
  context:
    'Reconcile dev=off/prod=on LiveKit secret parity via switchboard and unify mind_model into ontology consolidation.',
} as const satisfies FlagSpec;

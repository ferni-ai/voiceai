import type { FlagSpec } from '../flag-spec.js';

// shows "I'll remember" in the app after a fact is stored
export const REMEMBER_MOMENT = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

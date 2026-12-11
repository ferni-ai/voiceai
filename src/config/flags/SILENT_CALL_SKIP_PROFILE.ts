import type { FlagSpec } from '../flag-spec.js';

// a call with no caller turn is not counted in the profile (services/session/silent-call.ts)
export const SILENT_CALL_SKIP_PROFILE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

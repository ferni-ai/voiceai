import type { FlagSpec } from '../flag-spec.js';

// on: enforces HMAC/JWT-signed dispatch session identity at dispatch auth entrypoints,
// rejecting forged or unsigned account claims fail-closed with 401 (#1212).
// off = existing dispatch auth behavior.
export const SIGNED_DISPATCH_IDENTITY = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#1212',
  context: 'Enforce HMAC/JWT-signed dispatch session identity fail-closed (#1212)',
} as const satisfies FlagSpec;

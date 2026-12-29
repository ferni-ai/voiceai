import type { FlagSpec } from '../flag-spec.js';

// On: a call whose dispatch metadata says `memory: "none"` runs under a throwaway
// `ephemeral:` subject (voice-agent/ephemeral-call.ts) and that subject is erased through
// eraseUserRecord when the call ends, so the call leaves no memory. Off: the key is ignored.
export const EPHEMERAL_CALL = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6483',
} as const satisfies FlagSpec;

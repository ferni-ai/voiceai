import type { FlagSpec } from '../flag-spec.js';

// The one fact store keeps what dynamic_facts knew: "you said" provenance, events, and
// facts the caller asked Ferni to remember (writer, backfill and reader). Off is main as is.
export const ONE_STORE_FIDELITY = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#3682',
} as const satisfies FlagSpec;

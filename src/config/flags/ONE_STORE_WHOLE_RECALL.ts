import type { FlagSpec } from '../flag-spec.js';

// MEMORY_ONE_STORE=on recalls from every current claim (up to 2,000, newest learned first),
// not the 300 last confirmed; the semantic index still embeds only the newest 300.
export const ONE_STORE_WHOLE_RECALL = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#3682',
} as const satisfies FlagSpec;

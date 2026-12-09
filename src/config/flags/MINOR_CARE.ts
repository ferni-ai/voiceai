import type { FlagSpec } from '../flag-spec.js';

// off | shadow | on: a caller who sounds under 18 keeps nothing personal from the call and gets
// a gentle older-friend care note (utils/minor-care.ts).
export const MINOR_CARE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while minor-care safeguards complete rollout.',
} as const satisfies FlagSpec;

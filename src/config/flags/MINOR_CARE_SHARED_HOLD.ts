import type { FlagSpec } from '../flag-spec.js';

// on (with MINOR_CARE): a held caller's hold is shared (minor_care_holds/{uid}, no words), so the
// API server, outreach and other calls see it too (minor-care-shared-hold.ts)
export const MINOR_CARE_SHARED_HOLD = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while cross-process minor-care shared holds complete rollout.',
} as const satisfies FlagSpec;

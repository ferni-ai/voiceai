import type { FlagSpec } from '../flag-spec.js';

// on (with MINOR_CARE): a signed-in account owner who says they're under 18 is held too (minor-care.ts)
export const MINOR_CARE_OWNERS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while minor-care owner safeguards complete rollout.',
} as const satisfies FlagSpec;

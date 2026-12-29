import type { FlagSpec } from '../flag-spec.js';

export const OWNER_MESSAGE_CALLS_LIVE = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#5570',
} as const satisfies FlagSpec;

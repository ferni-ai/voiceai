import type { FlagSpec } from '../flag-spec.js';

export const HANDOFF_NO_STOCK_PRAISE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-12',
  issue: '#5155',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

export const STOCK_ACK_OPENER = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-15',
  issue: '#5337',
} as const satisfies FlagSpec;

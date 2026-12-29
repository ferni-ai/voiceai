import type { FlagSpec } from '../flag-spec.js';

export const SMS_DELIVERY_RECEIPTS = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6440',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

export const PHONE_LINK_BY_VOICE = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6523',
} as const satisfies FlagSpec;

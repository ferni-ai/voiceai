import type { FlagSpec } from '../flag-spec.js';

export const PUSH_MULTI_TOKEN_KINDS = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5382',
} as const satisfies FlagSpec;

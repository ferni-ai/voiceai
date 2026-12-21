import type { FlagSpec } from '../flag-spec.js';

export const MULTIMODAL_RISK_TRAJECTORY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5976',
} as const satisfies FlagSpec;

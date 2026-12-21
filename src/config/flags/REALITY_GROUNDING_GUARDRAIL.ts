import type { FlagSpec } from '../flag-spec.js';

export const REALITY_GROUNDING_GUARDRAIL = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-21',
  issue: '#5971',
} as const satisfies FlagSpec;

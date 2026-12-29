import type { FlagSpec } from '../flag-spec.js';

export const REMINDER_REPEATS = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6403',
} as const satisfies FlagSpec;

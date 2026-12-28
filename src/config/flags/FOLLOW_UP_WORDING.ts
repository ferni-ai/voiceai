import type { FlagSpec } from '../flag-spec.js';

export const FOLLOW_UP_WORDING = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6017',
  context:
    'Call-summary follow-ups (shown as Promises) are written as the thing itself, never about the caller in the third person (memory/operations/follow-up-wording.ts).',
} as const satisfies FlagSpec;

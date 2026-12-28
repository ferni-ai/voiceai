import type { FlagSpec } from '../flag-spec.js';

export const OPEN_LOOP_CLEAN_TEXT = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6017',
  context:
    'Open loops keep only the plan, facing the caller, and skip filler-only loops ("you were going to i need to um").',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

export const KNOWN_PEOPLE_ONLY = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6017',
  context:
    'What Ferni Knows lists only people under People; things go under your life now, stand-ins are hidden, details read as words (intelligence/memory-view/known-people.ts).',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

/** One more everyday-rules bullet: nerve and regret idioms about an ordinary task (#6592). */
export const CRISIS_CLASSIFIER_NERVE_IDIOMS = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6592',
} as const satisfies FlagSpec;

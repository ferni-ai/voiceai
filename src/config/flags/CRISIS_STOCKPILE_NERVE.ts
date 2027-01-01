import type { FlagSpec } from '../flag-spec.js';

/** A pharmacy stock-up said with a nerve idiom reads the caller's own explicit crisis (#6604). */
export const CRISIS_STOCKPILE_NERVE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6604',
} as const satisfies FlagSpec;

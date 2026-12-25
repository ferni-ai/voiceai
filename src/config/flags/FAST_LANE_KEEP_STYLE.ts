import type { FlagSpec } from '../flag-spec.js';

// on: with FAST_LANE_COMPACT_REMINDER, a casual turn keeps the style note's essential sentences. Read in agents/personas/fast-lane-style-brief.ts.
export const FAST_LANE_KEEP_STYLE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#6201',
} as const satisfies FlagSpec;

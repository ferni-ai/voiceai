import type { FlagSpec } from '../flag-spec.js';

// on: with FAST_LANE_COMPACT_REMINDER, a casual turn keeps the told note (cut to fit) instead of dropping it. Read in agents/personas/fast-lane-compact-reminder.ts.
export const TOLD_NOTE_SURVIVES_COMPACT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: '#6293',
} as const satisfies FlagSpec;

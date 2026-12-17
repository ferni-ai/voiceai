import type { FlagSpec } from '../flag-spec.js';

// on: choreographs a new caller's first 3 minutes across four natural beats (warm spark, perceptive mirror, one instant win, earned callback) while yielding immediately on distress or crisis. Read in services/coaching/magic-first-call.ts.
export const MAGIC_FIRST_CALL = {
  default: 'off',
  owner: 'intelligence',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

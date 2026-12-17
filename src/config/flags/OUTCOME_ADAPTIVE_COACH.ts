import type { FlagSpec } from '../flag-spec.js';

// on: adapts Ferni's coaching stance (reflection balance, loving candor, tiny steps, Socratic mirroring) per user from observed 48h/30d coaching move outcomes. Read in services/coaching/outcome-adaptive-coach.ts.
export const OUTCOME_ADAPTIVE_COACH = {
  default: 'off',
  owner: 'intelligence',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

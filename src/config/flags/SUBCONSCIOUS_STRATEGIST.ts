import type { FlagSpec } from '../flag-spec.js';

// on: runs the async deep-thinking subconscious strategist between turns and after calls to synthesize multi-session patterns, avoidance loops, and loving-candor coaching hypotheses onto the live call context. Read in services/coaching/subconscious-strategist.ts.
export const SUBCONSCIOUS_STRATEGIST = {
  default: 'off',
  owner: 'intelligence',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

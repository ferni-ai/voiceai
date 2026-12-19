import type { FlagSpec } from '../flag-spec.js';

// on: Aggressive sub-second VAP endpointing floor actuator + casual non-list human volley brevity shaping targeting medianGapMs < 900 ms and crisp conversational turns. Read in agents/multi-agent/speculative-turn-actuator.ts.
export const SPECULATIVE_PREWARM_ACTUATOR = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

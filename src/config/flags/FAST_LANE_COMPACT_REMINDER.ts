import type { FlagSpec } from '../flag-spec.js';

// on: Compacts verbose per-turn turn_reminder boilerplate on verified casual fast-lane chit-chat turns (cutting ~1,000 uncached prefill tokens/turn while preserving Vertex explicit cache and safety/crisis/tool fidelity). Read in agents/personas/fast-lane-compact-reminder.ts.
export const FAST_LANE_COMPACT_REMINDER = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

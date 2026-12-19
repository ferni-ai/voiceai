import type { FlagSpec } from '../flag-spec.js';

// on: Dynamic conversational turn-length rhythm shaping, speculative VAP pre-gen tracking, and organic micro-breath presence. Read in agents/multi-agent/living-voice-rhythm.ts.
export const HUMAN_TURN_RHYTHM = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

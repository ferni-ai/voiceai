import type { FlagSpec } from '../flag-spec.js';

// on: Pre-final interim clause endpointing tightening + trailing-tag false-start guard cooperating with PREEMPT_STABLE_CONTEXT and TURN_OPENING_SOUND=early to push perceived reply gap into the sub-700 ms human sweet spot. Read in agents/multi-agent/preemptive-subsecond-bridge.ts.
export const PREEMPTIVE_SUBSECOND_BRIDGE = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

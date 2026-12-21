import type { FlagSpec } from '../flag-spec.js';

// on: Immediately drains rtc AudioSource queue on confirmed barge-in (via pauseNow/clearQueue) and accelerates explicit interrupt cue words while preserving 100% backchannel survival. Read in agents/multi-agent/duplex-fast-yield.ts.
export const DUPLEX_FAST_YIELD = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: Immediate PCM hard-zero + LiveKit outbound buffer flush inside DuplexMixerOutput on confirmed barge-in, dropping interrupt stop latency from ~1440 ms toward <600 ms while preserving backchannel survival. Read in agents/multi-agent/duplex-barge-in-flush.ts.
export const DUPLEX_FAST_BARGE_IN_FLUSH = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

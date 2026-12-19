import type { FlagSpec } from '../flag-spec.js';

// on: Enables aggressive clause-1 Cartesia Sonic-3 streaming on every turn (not just Turn 1) and wires zero-wait PAUSE_HOLD EOT release on clear non-setup turns to drive true Sonic-3 replyDelayMs toward sub-700 ms. Read in agents/shared/performance/streaming-tts-transform.ts and agents/multi-agent/preemptive-subsecond-bridge.ts.
export const SONIC_CLAUSE_STREAM_FLUSH = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

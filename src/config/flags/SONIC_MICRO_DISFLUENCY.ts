import type { FlagSpec } from '../flag-spec.js';

// on: Budgeted, zero-latency Cartesia Sonic-3.6 human micro-prosody transform (organic thinking beats, persona-tuned laughter bursts, and comma self-repairs with zero caption markup leaks; strictly disabled on heavy/crisis/tool turns). Read in agents/multi-agent/sonic-micro-disfluency.ts.
export const SONIC_MICRO_DISFLUENCY = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

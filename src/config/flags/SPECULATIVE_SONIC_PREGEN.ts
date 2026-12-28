import type { FlagSpec } from '../flag-spec.js';

// on: Enables speculative Cartesia Sonic-3 pre-generation paired with a silent hold-and-instant-release PCM buffer on DuplexMixerOutput so casual turns achieve sub-250 ms reply onset with 100% of Sonic-3 SSML, PostTTSTransform, and CrisisGate preserved. Read in agents/multi-agent/speculative-sonic-pregen.ts, agents/multi-agent/preemptive-tts.ts, and agents/multi-agent/hybrid-native-audio-plane.ts.
export const SPECULATIVE_SONIC_PREGEN = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

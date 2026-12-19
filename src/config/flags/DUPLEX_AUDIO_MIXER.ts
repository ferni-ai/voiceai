import type { FlagSpec } from '../flag-spec.js';

// on: tight-paced Rust 4-layer DuplexAudioOutput replaces hard clearQueue barge-in with duck-then-yield physics, room air, overlay mixing, and stereo persona pan. Read in agents/multi-agent/duplex-audio-output.ts.
export const DUPLEX_AUDIO_MIXER = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: Rust single-hop acoustic perception, live speaker verification, and audio-native EOT feed overlap-arbiter and multimodal-eot. Read in speech/turn-taking/rust-human-perception.ts.
export const RUST_ACOUSTIC_EOT = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

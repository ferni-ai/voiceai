import type { FlagSpec } from '../flag-spec.js';

// on: 50 Hz dual-channel Rust Voice Activity Projection (256 futures) forecasts turn shifts, backchannel windows, and speculative LLM/TTS pre-warm before silence begins. Read in speech/turn-taking/rust-human-perception.ts.
export const RUST_VAP_PROJECTION = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

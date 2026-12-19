import type { FlagSpec } from '../flag-spec.js';

// on: routes real-time 20ms audio mixing, AEC, speaker verification, and 50Hz VAP to the standalone Rust media plane sidecar over Unix Domain Socket. Read in agents/multi-agent/rust-media-plane-client.ts.
export const RUST_MEDIA_PLANE = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

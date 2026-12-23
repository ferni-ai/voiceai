import type { FlagSpec } from '../flag-spec.js';

// on: Rust sub-band NLMS AEC & double-talk detector replaces JS GateV0 envelope correlation and provides echo-cleaned PCM. Read in agents/multi-agent/self-voice-gate/rust-aec-bridge.ts.
export const RUST_SUBBAND_AEC = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: Bound WebRTC AudioSource output queue to 80 ms and flush rtc.AudioSource synchronously on hard-cut barge-in. Read in agents/multi-agent/direct-rust-webrtc-output.ts.
export const DIRECT_RUST_WEBRTC_OUTPUT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5523',
  context: '80 ms bounded direct Rust WebRTC output queue with synchronous barge-in drain',
} as const satisfies FlagSpec;

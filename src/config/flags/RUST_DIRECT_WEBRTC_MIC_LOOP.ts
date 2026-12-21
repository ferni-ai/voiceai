import type { FlagSpec } from '../flag-spec.js';

// on: Forward echo-cleaned mic PCM directly to Rust binary media-plane auto-cut detector and sync hard-cut yields back to DuplexMixerOutput. Read in agents/multi-agent/rust-direct-webrtc-mic-loop.ts.
export const RUST_DIRECT_WEBRTC_MIC_LOOP = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'zero-node binary mic PCM loop driving Rust <20us direct WebRTC hard-cut barge-in flushes',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: Feed echo-cleaned mic PCM to the Rust binary media plane's barge-in detector, report only (autoCut off; cutting stays in Node). Read in agents/multi-agent/rust-direct-webrtc-mic-loop.ts.
export const RUST_DIRECT_WEBRTC_MIC_LOOP = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'binary mic PCM feed to the Rust media-plane barge-in detector; reports only, never cuts',
} as const satisfies FlagSpec;

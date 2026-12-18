import type { FlagSpec } from '../flag-spec.js';

// on: Spawn `ferni-media-plane --binary --stdio` over zero-base64 binary IPC instead of NDJSON when RUST_MEDIA_PLANE=on. Read in agents/multi-agent/frontier-voice-runtime.ts.
export const RUST_MEDIA_PLANE_BINARY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5523',
  context: 'zero-copy binary IPC framing for out-of-process Rust media-plane sidecar',
} as const satisfies FlagSpec;

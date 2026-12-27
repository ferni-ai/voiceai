import type { FlagSpec } from '../flag-spec.js';

// on: Offload Woodworth ITD/ILD binaural spatial roundtable PCM rendering to Rust binary media plane (`OP_SPATIAL_RENDER`), falling back to local JS when off or unavailable. Read in agents/multi-agent/spatial-roundtable-audio.ts and agents/multi-agent/duplex-living-dsp.ts.
export const RUST_SPATIAL_ROUNDTABLE_DSP = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
} as const satisfies FlagSpec;

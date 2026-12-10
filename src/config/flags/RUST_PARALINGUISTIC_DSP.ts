import type { FlagSpec } from '../flag-spec.js';

// on: native Rust paralinguistic DSP replaces constant NATIVE_VOICE_QUALITY placeholders with real acoustic measurements (jitter, shimmer, HNR, F0 tremor, breathiness, spectral tilt, and streaming paralinguistic event detectors for sigh, voice crack/sob, genuine vs nervous laugh). off: native prosody mapping stays byte-identical to main with NATIVE_VOICE_QUALITY defaults.
export const RUST_PARALINGUISTIC_DSP = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: 'https://github.com/ferni-ai/voiceai/issues/3603',
  context:
    'validate real Rust acoustic voice quality and paralinguistic event accuracy on dev calls',
} as const satisfies FlagSpec;

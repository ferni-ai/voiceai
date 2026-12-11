import type { FlagSpec } from '../flag-spec.js';

// on: Multimodal End-of-Turn detector (LiveKit Turn Detector v1.1 conditioning on prior agent utterance + caller turn state/waveform hints) with deterministic timeout fail-safe to Smart Turn v2 fallback (speech/turn-taking/multimodal-eot.ts). Off: byte-identical to existing turn-patience and cartesia-cascade behavior.
export const LIVEKIT_EOT_V1_1 = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
  context: 'Wave 8 PR 8.1 multimodal EOT v1.1 conditioning with Smart Turn v2 timeout fallback.',
} as const satisfies FlagSpec;

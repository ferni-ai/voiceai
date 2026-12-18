import type { FlagSpec } from '../flag-spec.js';

// On: fuses live audio-prosody mismatch (voice-mismatch.ts), Trait-State Kalman tracking (#5458), Alliance Rupture Repair (#5512), and Epistemic Anti-Sycophancy (#5512) into live voice turns via friendNotes (fail-closed on crisis, support, heavy, and minor holds). Off: friendNotes is byte-identical to main.
export const FRONTIER_LIVE_VOICE_FUSION = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 Wire 1: live voice-turn fusion of prosody mismatch, Trait-State Kalman state, alliance rupture repair, and epistemic anti-sycophancy.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// off | on: enables hybrid native-audio S2S pipeline providers (persona-plex, gemini-native-audio) when AUDIO_CRISIS_GOVERNOR=on and health-verified (config/realtime-crisis-gate.ts). Hard-requires AUDIO_CRISIS_GOVERNOR=on; fails closed otherwise.
export const HYBRID_NATIVE_AUDIO_PIPELINE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#4706',
  context:
    'Wave 8 PR 8.3 isolated crisis lane: hybrid native-audio pipeline hard-gated on Audio Crisis Governor',
} as const satisfies FlagSpec;

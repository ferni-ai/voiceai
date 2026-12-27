import type { FlagSpec } from '../flag-spec.js';

// off | on: parallel track-level streaming Audio Crisis Governor + <100ms LiveKit output-track Audio Circuit Breaker (safety/audio-crisis-governor.ts, config/realtime-crisis-gate.ts). Owner-first rollout; required for safe native/hybrid S2S startup when REALTIME_WITHOUT_CRISIS_GATE is off.
export const AUDIO_CRISIS_GOVERNOR = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#4706',
  context: 'Wave 8 PR 8.3 isolated crisis lane: track-level streaming Audio Crisis Governor',
} as const satisfies FlagSpec;

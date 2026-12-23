import type { FlagSpec } from '../flag-spec.js';

// on: bounded closed-loop caller loudness/pace/warmth entrainment and LiveKit client route/WebRTC telemetry tune TTS and AEC. Read in agents/realtime/client-audio-telemetry.ts.
export const VOCAL_ENTRAINMENT = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

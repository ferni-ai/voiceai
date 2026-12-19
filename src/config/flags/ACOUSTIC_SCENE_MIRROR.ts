import type { FlagSpec } from '../flag-spec.js';

// on: Real-time 16 kHz acoustic scene & affect mirroring (whisper-quiet softening, driving-noise hands-free clarity, laughter contagion). Read in agents/multi-agent/acoustic-scene-mirror.ts.
export const ACOUSTIC_SCENE_MIRROR = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

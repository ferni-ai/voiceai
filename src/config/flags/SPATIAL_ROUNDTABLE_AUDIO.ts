import type { FlagSpec } from '../flag-spec.js';

// on: Rust Woodworth ITD/ILD binaural 3D stereo spatialization for multi-persona roundtables with AirPods head-yaw focus tracking. Read in agents/multi-agent/spatial-roundtable-audio.ts.
export const SPATIAL_ROUNDTABLE_AUDIO = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

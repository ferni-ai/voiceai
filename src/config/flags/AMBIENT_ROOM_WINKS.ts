import type { FlagSpec } from '../flag-spec.js';

// on: ephemeral single-turn ambient room winks (dog bark + pet name, steady rain, doorbell 25s auto-pause, kettle, early/late caller yawn) and subtle weather/circadian avatar atmosphere (ambient-room-winks.ts, environment-tracker.ts, turn-patience.ts, quirk-note.ts, AliveShader.swift, glow-layer.ts). Off: existing behavior unchanged.
export const AMBIENT_ROOM_WINKS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;

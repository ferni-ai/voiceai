import type { FlagSpec } from '../flag-spec.js';

// on: AirPods 6-DOF head gestures (nod, shake, turned_away, tilt_thinking) over ferni.audio_telemetry steer overlap arbitration, duplex ducking, and thinking-pause EOT. Read in agents/realtime/client-audio-telemetry.ts.
export const AIRPODS_HEAD_MOTION = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

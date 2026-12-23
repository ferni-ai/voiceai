import type { FlagSpec } from '../flag-spec.js';

// on: enables Wave 12 PR 12.1 opt-in push-to-show LiveKit vision keyframe sampling (1-2 frames/turn, zero retention, tainted external context). Read in speech/multimodal/vision-keyframe-track.ts; off = disabled.
export const LIVEKIT_VISION_TRACK = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#4920',
  context: 'Wave 12 PR 12.1 opt-in zero-retention LiveKit vision keyframe track.',
} as const satisfies FlagSpec;

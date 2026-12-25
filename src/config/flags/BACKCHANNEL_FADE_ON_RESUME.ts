import type { FlagSpec } from '../flag-spec.js';

// on: when the caller talks again over a listening clip, the clip fades out over its 20 ms ramp at any age, not only in its first 200 ms. Read in direct-clip-track.ts (cancelIfFresh); off = only a clip under 200 ms old is cut.
export const BACKCHANNEL_FADE_ON_RESUME = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#5484',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: enables AliveRig corner-guest silent comedic reactions (perk, deadpanBlink, miniCheer),
// BPM/2 musical head-bob sway in iOS AliveRig/AvatarDirector, and bounded track BPM exposure
// from DJController (dj-controller.ts). Off: baseline AliveRig physics and DJController state/events.
export const ALIVE_GUEST_REACTIONS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: applies per-caller calibrated ink-2 endpointing patience (endThreshold, pauseHold)
// learned from bogle_users/{uid}/style_profile/endpointing. Off keeps global endpointing
// byte-identical.
export const PER_CALLER_ENDPOINTING = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#718',
  context: 'Wave 11 PR 11.1 per-caller ink-2 endpointing patience calibrator',
} as const satisfies FlagSpec;

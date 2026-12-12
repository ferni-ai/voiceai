import type { FlagSpec } from '../flag-spec.js';

// on: voice-triggered Devil's Advocate / Roast My Plan (2-min TTL, 3 stress-tests, 9 persona lenses), earned affectionate pattern-tease (rapport >= established), and rare prosody-divergence Unfiltered Version cue (playful-friction.ts). Off: existing turn behavior unchanged.
export const DEVILS_ADVOCATE_MODE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/twin/circadian-oscillator for Borbely two-process circadian and ultradian phase-locked scheduling. Off: returns false with byte-identical off behavior.
export const BEYOND2030_CIRCADIAN_OSCILLATOR = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Beyond-2030 B4: Borbely two-process homeostatic and circadian oscillator with 90-minute ultradian focus waves and bright-light phase-response curve scheduling.',
} as const satisfies FlagSpec;

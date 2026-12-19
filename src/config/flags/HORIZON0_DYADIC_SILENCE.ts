import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/music/horizon0/dyadic-silence for dyadic vocal entrainment scoring and insight-protecting silence arbitration. Off: returns false with byte-identical off behavior.
export const HORIZON0_DYADIC_SILENCE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Horizon-Zero H5: Dyadic conversational physics measuring pitch/rate entrainment and holding bounded silence (up to 2.4s) during active cognitive synthesis while responding immediately to direct questions or safety holds.',
} as const satisfies FlagSpec;

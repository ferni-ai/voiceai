import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/bth/:userId/mediated-bargaining for privacy-preserving dual-agent Nash and Kalai-Smorodinsky ZOPA mediation. Off: returns false with byte-identical off behavior.
export const BEYOND2030_MEDIATED_BARGAINING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-30',
  issue: '#5487',
  context:
    'Beyond-2030 B3: Privacy-preserving dual-agent mediated bargaining over bounded numeric utility profiles using exact Nash and Kalai-Smorodinsky ZOPA solutions without raw preference disclosure.',
} as const satisfies FlagSpec;

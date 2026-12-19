import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/bth/:userId/mediated-bargaining for bilateral Nash and Kalai-Smorodinsky ZOPA mediation. Off: returns false with byte-identical off behavior.
export const BEYOND2030_MEDIATED_BARGAINING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Beyond-2030 B3: Bilateral Nash and Kalai-Smorodinsky ZOPA mediation over bounded numeric preference profiles with input-redacted response outputs (sealed multi-party transport is separate).',
} as const satisfies FlagSpec;

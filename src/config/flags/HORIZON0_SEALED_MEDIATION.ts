import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/ambient-mode/horizon0/sealed-mediation for two-party authenticated mediation sessions where each participant submits only their own preferences. Off: returns false with byte-identical off behavior.
export const HORIZON0_SEALED_MEDIATION = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Horizon-Zero H3: Two-party authenticated mediation sessions isolating each member submission under separate auth tokens, wiping transient profiles on settlement, and returning only the fair ZOPA outcome.',
} as const satisfies FlagSpec;

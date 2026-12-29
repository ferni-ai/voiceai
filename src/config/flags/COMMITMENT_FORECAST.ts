import type { FlagSpec } from '../flag-spec.js';

// on (with ONTOLOGY_CORE and LIFE_OUTCOME_LEDGER): at each recorded commitment check-in, Ferni's
// forecast that the promise was kept, made from the caller's earlier check-ins only, is saved as an
// ontology prediction and resolved with the answer, so sentient calibration can score it against
// the caller's own base rate (services/outcomes/commitment-forecast.ts). Off: no read, no write.
export const COMMITMENT_FORECAST = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6387',
  context: 'Breakthrough move 4: per-person prediction ledger scored against base rate.',
} as const satisfies FlagSpec;

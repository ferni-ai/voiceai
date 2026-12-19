import type { FlagSpec } from '../flag-spec.js';

// On: enables nightly counterfactual trajectory self-play with Human-Agency safe playbook promotion on POST /api/twin/sentient/selfplay. Off: endpoint returns false with byte-identical off behavior.
export const SENTIENT_COUNTERFACTUAL_SELFPLAY = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Sentient Mind S4: nightly counterfactual self-play over conversation turns with hard Human-Agency and dependency non-regression promotion gates.',
} as const satisfies FlagSpec;

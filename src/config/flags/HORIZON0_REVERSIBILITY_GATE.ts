import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /auth/horizon0/reversibility-gate for formal reversibility calculus and expected-regret action gating. Off: returns false with byte-identical off behavior.
export const HORIZON0_REVERSIBILITY_GATE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Horizon-Zero H6: Formal reversibility calculus and counterfactual expected-regret action gate separating silent auto-execute-with-undo errands from 5-second voice confirmations and explicit approvals.',
} as const satisfies FlagSpec;

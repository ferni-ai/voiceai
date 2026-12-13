import type { FlagSpec } from '../flag-spec.js';

// On: enables REMI-style personal causal graph 3-hop counterfactual reasoning and BDI Goal-Value-Action drift detection (src/intelligence/reasoning/). Off: causal traversal and drift detection are zero-work no-ops.
export const ONTOLOGY_CAUSAL_BDI = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 5.2 Wave 5 (#3682): Personal Causal Graph 3-hop counterfactual reasoner and BDI Goal-Value-Action drift detector; keep off until Wave 5 eval gates pass.',
} as const satisfies FlagSpec;

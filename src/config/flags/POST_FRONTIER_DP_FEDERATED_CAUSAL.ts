import type { FlagSpec } from '../flag-spec.js';

// On: enables Post-Frontier P4 (epsilon, delta)-DP Federated Hierarchical-Bayes Causal Wisdom endpoints under /api/frontier/wisdom/dp-federated-*. Off: endpoints return false with byte-identical off behavior.
export const POST_FRONTIER_DP_FEDERATED_CAUSAL = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-30',
  issue: '#5487',
  context:
    'Post-Frontier P4 (Pillar 6): differentially private clipped Gaussian-mechanism federated causal gradient aggregation and conjugate Hierarchical-Bayes shrinkage into the Personal SCM.',
} as const satisfies FlagSpec;

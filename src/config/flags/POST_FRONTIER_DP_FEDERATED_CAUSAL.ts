import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/frontier/wisdom/dp-federated-aggregate and /dp-federated-shrink for (epsilon, delta)-DP federated causal prior aggregation and Hierarchical-Bayes shrinkage. Off: returns false with byte-identical off behavior.
export const POST_FRONTIER_DP_FEDERATED_CAUSAL = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Post-Frontier P4 (Pillar 6): (epsilon, delta)-DP federated causal gradient aggregation over a public edge schema with noisy count thresholding and conjugate Hierarchical-Bayes shrinkage.',
} as const satisfies FlagSpec;

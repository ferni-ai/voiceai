import type { FlagSpec } from '../flag-spec.js';

// On: enables Active Inference Expected Free Energy G(pi) policy selection and epistemic question ranking on POST /api/intelligent-routing/post-frontier/efe. Off: endpoint returns false with byte-identical off behavior.
export const POST_FRONTIER_ACTIVE_INFERENCE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Post-Frontier P1: Active Inference Expected Free Energy G(pi) unifying epistemic information gain, pragmatic flourishing alignment, and interaction restraint.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/intelligent-routing/frontier-evals/post-frontier-proof to run the 7-engine live production quantitative proof suite on held-out generated datasets. Off: returns false with byte-identical off behavior.
export const POST_FRONTIER_PROOF_SUITE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Post-Frontier P6: live quantitative proof suite invoking 7 production intelligence engines on seeded held-out datasets against honest baselines.',
} as const satisfies FlagSpec;

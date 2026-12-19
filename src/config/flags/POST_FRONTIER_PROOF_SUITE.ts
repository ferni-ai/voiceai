import type { FlagSpec } from '../flag-spec.js';

// On: enables POST /api/intelligent-routing/frontier-evals/post-frontier-proof to execute the deterministic 7-pillar quantitative benchmark proving all Post-Frontier 2028-2030 pillars outperform 2026-2027 baselines. Off: returns false with byte-identical off behavior.
export const POST_FRONTIER_PROOF_SUITE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-30',
  issue: '#5487',
  context:
    'Post-Frontier P6: unified deterministic 7-pillar mathematical and empirical proof suite comparing Pillars 1-7 against 2026-2027 frontier baselines.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// On: enables deterministic 30-day and 365-day longitudinal Better-Than-Human behavioral evaluation suite on /api/intelligent-routing/frontier-evals (admin-only). Off: endpoint returns false with byte-identical off behavior.
export const FRONTIER_LONGITUDINAL_EVAL = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Frontier 2027 PR 7: longitudinal 30-day and 365-day Better-Than-Human behavioral eval harness comparing adaptive cognitive companion vs. static baseline.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// On: enables per-person Structural Causal Model (SCM) fitting and Pearl do-calculus counterfactual simulation on /api/ambient-mode/scm/analyze. Off: endpoint returns false with byte-identical off behavior.
export const FRONTIER_PERSONAL_SCM = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Frontier 2027 PR 5: personal structural causal model fitting and Pearl do-calculus counterfactual life simulator.',
} as const satisfies FlagSpec;

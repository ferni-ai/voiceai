import type { FlagSpec } from '../flag-spec.js';

// On: enables Multi-Domain Life Pareto Frontier Solver (Sheaf Coherence x Personal SCM) and Tomorrow Context Pre-Compiler on POST /api/ambient-mode/life-pareto. Off: endpoint returns false with byte-identical off behavior.
export const FRONTIER_PARETO_PRECOMPILER = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 PR C: multi-domain life Pareto frontier solver combining cellular sheaf coherence with Pearl do-calculus counterfactuals and tomorrow brief pre-compilation.',
} as const satisfies FlagSpec;

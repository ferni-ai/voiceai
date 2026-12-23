import type { FlagSpec } from '../flag-spec.js';

// On: runs the Beyond-Frontier nightly stack (Life Pareto Tomorrow Pre-Compiler #5520, WCLS Causal Excursion #5521, and Cognitive Loop Consolidation #5495) inside handleMemoryConsolidation, skipping minor-held accounts. Off: handleMemoryConsolidation is byte-identical to main.
export const FRONTIER_NIGHTLY_BEYOND_STACK = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 Wire 3: nightly scheduled execution of Life Pareto Tomorrow Pre-Compiler, WCLS causal excursion calibration, and cognitive loop persistence.',
} as const satisfies FlagSpec;

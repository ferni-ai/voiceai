import type { FlagSpec } from '../flag-spec.js';

// on: PEARL / cMABxBCT contextual coaching bandit selects among 8 evidence-based
// Behavior Change Techniques using PR 11.1's 7-30 day delayed-outcome reward objective.
// Off keeps coaching behavior byte-identical.
export const CMAB_BCT_COACHING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#718',
  context: 'Wave 11 PR 11.2 PEARL / cMABxBCT contextual coaching bandit',
} as const satisfies FlagSpec;

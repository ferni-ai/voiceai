import type { FlagSpec } from '../flag-spec.js';

// on: Priority-rank, deduplicate, and char-budget non-safety turn context injections with attribution telemetry. Read in agents/processors/turn-processor/inject-context.ts.
export const CONTEXT_COMPILER_BUDGET = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'priority-ranked budgeted context compiler with causal attribution for non-safety turn injections',
} as const satisfies FlagSpec;

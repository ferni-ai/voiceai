import type { FlagSpec } from '../flag-spec.js';

// on: partitions mid-call tools into inline (<350ms) vs async background (>350ms) with immediate conversational handles, strict idempotency keys, safety-abort cancellation, and out-of-order clause-boundary callback fusion (agents/cognition/dual-process/async-tool-dispatcher.ts). Off: legacy blocking tool execution unchanged.
export const NON_BLOCKING_ASYNC_TOOLS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4921',
  context:
    'Keep if async tool partitioning achieves 0 dead-air stalls >500ms and 0 duplicate retries in fault-injection evals; else delete.',
} as const satisfies FlagSpec;

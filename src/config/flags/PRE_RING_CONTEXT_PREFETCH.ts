import type { FlagSpec } from '../flag-spec.js';

// on: Fast bounded pre-ring context prefetch (upcoming calendar + open commitments) injected as a privacy-guarded Turn-1 situational briefing. Read in agents/multi-agent/pre-ring-prefetch.ts.
export const PRE_RING_CONTEXT_PREFETCH = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

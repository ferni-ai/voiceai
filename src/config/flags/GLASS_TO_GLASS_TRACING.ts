import type { FlagSpec } from '../flag-spec.js';

// on: correlate per-turn client ferni.turn_trace relative monotonic offsets with server pipeline spans into glass-to-glass latency waterfalls (agents/shared/glass-to-glass-correlator.ts)
export const GLASS_TO_GLASS_TRACING = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4915',
} as const satisfies FlagSpec;

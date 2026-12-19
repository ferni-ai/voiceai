import type { FlagSpec } from '../flag-spec.js';

// on: Parallel chief-of-staff multi-call swarm fan-out (up to 4 concurrent outbound legs) with atomic first-win cancellation and live owner notification. Read in services/outreach/parallel-call-swarm.ts.
export const PARALLEL_CALL_SWARM = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;

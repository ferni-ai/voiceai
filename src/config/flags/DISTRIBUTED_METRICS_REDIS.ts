import type { FlagSpec } from '../flag-spec.js';

// on: replicates process-local observability counters, rolling latency samples,
// and gauges (DORA, FTIS routing, speech metrics) to Redis so horizontal Cloud Run
// and LiveKit voice worker replicas share a consistent fleet view.
// off: keeps metrics purely process-local with zero Redis traffic.
export const DISTRIBUTED_METRICS_REDIS = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: 'https://github.com/ferni-ai/voiceai/issues/5189',
  context:
    'Wave 2 SOTA multi-replica architecture: share telemetry state across Cloud Run & LiveKit workers via Redis.',
} as const satisfies FlagSpec;

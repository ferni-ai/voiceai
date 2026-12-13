import type { FlagSpec } from '../flag-spec.js';

// on: export synthetic voice canary probe gauges to Cloud Monitoring (services/self-healing/cloud-metrics.ts, scripts/voice-canary/canary-bq-sink.mjs)
export const CANARY_METRICS_EXPORT = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4915',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: the ops orchestrator reports a provider down (Critical Services Down / Services Degraded) only after 3 failed health checks in a row, not on one; a single stalled probe is still counted and logged. Read in services/performance/ops-orchestrator.ts.
export const HEALTH_ALERT_STREAK = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#6345',
} as const satisfies FlagSpec;

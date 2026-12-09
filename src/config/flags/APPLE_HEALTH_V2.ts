import type { FlagSpec } from '../flag-spec.js';

// On: enables W7 Apple Health v2 summary-only daily totals ingest under apple_health_data/{uid}/daily (rejecting raw samples and source names, 35-day rolling retention, 100% daily deletion on disconnect, zero writes to facts). Off: zero-read/zero-write no-op.
export const APPLE_HEALTH_V2 = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 2.4 Wave 2 (W7): Apple Health v2 summary-only daily totals port and verified disconnect deletion; keep off until consent copy & eval gates pass.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: enables Wave 12 PR 12.1 native iOS sensor ingestion guard (W7 35-day daily totals, R2 place_arrival, hashed contacts). Read in services/sensors/w7-health-ingestion.ts; off = disabled.
export const IOS_SENSOR_PACK = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#4920',
  context: 'Wave 12 PR 12.1 native iOS sensor pack and W7 daily summary ingestion guard.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: serves GET /api/home?tz=<IANA> for the native iOS/Android Home Screen greeting (light follow-up, first visit, or time-of-day). Read in src/api/home/home-route.ts.
export const API_HOME = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5629',
} as const satisfies FlagSpec;

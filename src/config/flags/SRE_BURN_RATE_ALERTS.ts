import type { FlagSpec } from '../flag-spec.js';

// on: enable multi-window SLO error-budget burn-rate evaluation and zero-PII breach alerts (observability/slo/)
export const SRE_BURN_RATE_ALERTS = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4915',
} as const satisfies FlagSpec;

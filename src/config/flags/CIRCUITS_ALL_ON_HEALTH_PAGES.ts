import type { FlagSpec } from '../flag-spec.js';

// off | on: the health and diagnostics pages also list the utils/circuit-breaker breakers
// (Gmail, Stripe, SMS, embeddings...), not only the self-healing ones. conversation-health,
// which shapes what Ferni says about outages, is unchanged (services/self-healing/every-circuit.ts).
export const CIRCUITS_ALL_ON_HEALTH_PAGES = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#6227',
} as const satisfies FlagSpec;

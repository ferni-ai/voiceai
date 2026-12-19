import type { FlagSpec } from '../flag-spec.js';

// on: real-time per-session and monthly per-user USD metering unified on finops-prices.ts;
// dynamically throttles Heartbeat Thinker concurrency (K = 3 -> 1 -> 0), Dreaming cadence,
// and System-2 escalation tier to preserve >= 70% gross margin with zero hard call drops
// (services/finops/compute-budget-governor.ts). Off: pass-through uncapped defaults.
export const COMPUTE_BUDGET_GOVERNOR = {
  default: 'off',
  owner: 'billing',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4915',
  context:
    'Horizon Wave H0 PR H0.2: per-user USD compute-budget governor preserving >= 70% gross margin.',
} as const satisfies FlagSpec;

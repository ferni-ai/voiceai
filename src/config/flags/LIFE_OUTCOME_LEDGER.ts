import type { FlagSpec } from '../flag-spec.js';

// on: consent-gated, zero-PII 30/90/365-day Life-Outcome Ledger (bogle_users/{uid}/life_outcomes),
// non-intrusive 2-question voice wellbeing & social-vitality micro check-ins, and N-of-1 / cohort
// stepped-wedge causal attribution (services/outcomes/), and at a commitment check-in whether the
// promise was kept, partly done or not yet (follow-through/check-in-outcome.ts, #5572). Off:
// fail-closed no-op.
export const LIFE_OUTCOME_LEDGER = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4916',
  context:
    'Horizon Wave H0 PR H0.3: consent-gated zero-PII 30/90/365-day life-outcome ledger with erase/export parity.',
} as const satisfies FlagSpec;

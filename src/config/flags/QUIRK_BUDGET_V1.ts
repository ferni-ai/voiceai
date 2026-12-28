import type { FlagSpec } from '../flag-spec.js';

// on: fail-closed playfulness gate (quirk-gate.ts), per-call QuirkBudgetLedger scarcity caps + zero-PII Resonance EMA (quirk-budget.ts), and quirk outcome tracking (quirk-log.ts). Off: existing quirk behavior unchanged.
export const QUIRK_BUDGET_V1 = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;

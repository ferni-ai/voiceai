import type { FlagSpec } from '../flag-spec.js';

// On: enables Bayesian Epistemic Anti-Sycophancy (LaBToM/BASIL) and Alliance Micro-Rupture & Repair evaluation on /api/vibe/epistemic-check and /api/vibe/alliance-repair. Off: endpoints return false with byte-identical off behavior.
export const FRONTIER_EPISTEMIC_REPAIR = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 PR A: Bayesian epistemic stance + BASIL sycophancy guard and relational alliance micro-rupture detection & repair.',
} as const satisfies FlagSpec;

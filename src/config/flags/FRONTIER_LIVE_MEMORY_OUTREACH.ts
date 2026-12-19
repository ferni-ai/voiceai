import type { FlagSpec } from '../flag-spec.js';

// On: enables multi-hop spreading-activation + KL surprise reranking in proactive memory surfacing (#5461/#5460) and Trait-State / Causal Uplift restraint gating in outreach cadence (#5458). Off: both callers stay byte-identical to main.
export const FRONTIER_LIVE_MEMORY_OUTREACH = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 Wire 2: live spreading-activation/surprise memory reranking and causal restraint gating in proactive outreach.',
} as const satisfies FlagSpec;

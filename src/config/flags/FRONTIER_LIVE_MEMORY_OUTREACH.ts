import type { FlagSpec } from '../flag-spec.js';

// On: adds a Trait-State / Causal Uplift restraint hold to outreach cadence (#5458), after the unanswered-limit and cooldown checks; it can only hold outreach back. Off: cadenceHold stays byte-identical to main.
export const FRONTIER_LIVE_MEMORY_OUTREACH = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context: 'Beyond-Frontier 2027 Wire 2: causal restraint gating in proactive outreach cadence.',
} as const satisfies FlagSpec;

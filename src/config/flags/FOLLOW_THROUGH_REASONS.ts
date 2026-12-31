import type { FlagSpec } from '../flag-spec.js';

// on: the after-call commitment judge also copies the caller's own reason for a plan ("so I can
// keep up with my grandkids"), word for word from their turn, and a decision's logged rationale
// rides along. The follow-up keeps it as `why`, and when the call opener asks about it Ferni can
// hand that reason back if the plan stalled (frontier move 35, "why, not only what"). Off: the
// judge prompt, the stored rows and the opener's words are as on main.
export const FOLLOW_THROUGH_REASONS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6479',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// On: enables receptivity-gated Active Epistemic Curiosity VoI gap ranking and low-priority gentle question hints (src/intelligence/reasoning/epistemic-curiosity.ts). Off: curiosity engine is a zero-work no-op.
export const ACTIVE_CURIOSITY = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 5.2 Wave 5 (#3682): Receptivity-gated Active Epistemic Curiosity engine; keep off until distress/avoidance suppression eval gates pass.',
} as const satisfies FlagSpec;

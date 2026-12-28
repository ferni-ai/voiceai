import type { FlagSpec } from '../flag-spec.js';

// On: enables the closed-loop sentient continuity turn directive builder and nightly Brier outcome
// calibration engine (services/sentient-loop/). Off: fail-closed null return with zero overhead.
export const SENTIENT_CLOSED_LOOP_ENGINE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-04-30',
  issue: '#5487',
  context:
    'Moonshot PR 2: closed-loop sentient continuity and Brier/BSS/ECE epistemic outcome calibration engine.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// On: enables Moment Radar OntologyPrediction generation, R2 cue waking, and closed-loop
// Brier/Platt outcome calibration (src/intelligence/prediction/). Off: strict zero-read/zero-write no-op.
export const PREDICTIVE_COMPANION = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 5.3 Wave 5 (#3682): Moment Radar, OntologyPrediction generator, R2 cue waker, and Brier/Platt outcome calibrator; keep off until Wave 5 eval gates pass.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// On: enables Ontology-backed Coaching State Tracker (CST) turn updates and live director/coach guidance hints in context packets (src/intelligence/reasoning/coaching-state-tracker.ts). Off: live director/coach guidance is byte-identical.
export const COACHING_STATE_TRACKER = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 5.2 Wave 5 (#3682): Coaching State Tracker live guidance hook; keep off until multi-call coaching loop reduction gates pass.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on (with THEORY_OF_MIND): the after-call reading also asks, per pattern, what sets it off and what
// the caller tends to do or need next; mid-call, when their words match an established pattern's
// trigger, the mind note adds one private line predicting it (intelligence/theory-of-mind/
// prediction-note.ts, frontier moves 5-7). Off: readings and notes as on main.
export const MIND_NOTE_PREDICTION = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6388',
} as const satisfies FlagSpec;

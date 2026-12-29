import type { FlagSpec } from '../flag-spec.js';

// off | on (#4615): with CRISIS_MEANS_IN_HAND=live, a means-in-hand form's English match is set aside when it is someone else's message (a telling followed by a comma or colon, a message or song named as theirs, someone singing it) or a burn in the sun in the same sentence, so those lines no longer get the 911-first script. The caller's own words and own telling, and a cut at the beach, still read imminent. Off: as before. Read from process.env (safety/crisis-means-told-or-sun.ts, through freeOf in crisis-means-in-hand.ts).
export const CRISIS_MEANS_TOLD_OR_SUN = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#4615',
} as const satisfies FlagSpec;

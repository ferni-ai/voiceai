import type { FlagSpec } from '../flag-spec.js';

// on: appends Motivational Interviewing (DARN-CAT Change Talk / Sustain Talk / Ambivalence /
// Discord) reflection cues in turn-request-style.ts when no crisis risk is active.
// off: standard turn shaping with zero MI coaching notes.
export const MI_CHANGE_TALK_COACHING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6027',
} as const satisfies FlagSpec;

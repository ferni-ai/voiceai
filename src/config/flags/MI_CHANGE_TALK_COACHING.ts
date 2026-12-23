import type { FlagSpec } from '../flag-spec.js';

// on: turn-request-style.ts adds one Motivational Interviewing note to a shaped turn, read with
// therapeutic-frameworks' detectChangeTalk/detectSustainTalk (coaching/domain/mi-change-talk.ts):
// evoke or affirm change talk, reflect sustain talk. No note on a mixed read, a held turn, or
// once crisis risk is noted on the call.
// off: standard turn shaping with no MI note.
export const MI_CHANGE_TALK_COACHING = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6027',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// off | on (#6283): the sexual-boundary caller read no longer counts an adult's own class, course or lesson, a teacher in one, or memories of their own school days as cues of being under 18. Such a cue kept the boundary on for the rest of the call, where a failed read then held the call's memory (agents/personas/sexual-boundary.ts). Off: the read's prompt is unchanged.
export const SEXUAL_READ_ADULT_CLASSES = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-26',
  issue: '#6283',
} as const satisfies FlagSpec;

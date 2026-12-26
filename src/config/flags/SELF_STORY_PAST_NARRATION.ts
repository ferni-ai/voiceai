import type { FlagSpec } from '../flag-spec.js';

// on: first-person past narration ("one time", "years ago", "my dad and I drove") counts as a story Ferni told about himself, and lines about the caller, hypotheticals or quotes never do. Read in agents/personas/self-story.ts.
export const SELF_STORY_PAST_NARRATION = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: '#3846',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: gated triggers for VOICED_TAKES.surprised (bright pitch jump) & VOICED_TAKES['content-sigh'] (post-relief exhale) on DirectClipTrack, plus postLaughWarmth single-push smile continuity in reply-director.ts. Off: byte-identical baseline.
export const VOICED_REACTION_TRIGGERS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;

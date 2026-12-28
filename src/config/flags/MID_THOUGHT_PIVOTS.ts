import type { FlagSpec } from '../flag-spec.js';

// on: allow genuine late-arriving Loop-2/ego_v2 insights between sentence 1 and push 2 to trigger a gated mid-thought self-interrupt in continuation-tts.ts. Off: continuation-tts streams unchanged.
export const MID_THOUGHT_PIVOTS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;

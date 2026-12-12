import type { FlagSpec } from '../flag-spec.js';

// on: TASTE2 exact delivered-speech-boundary truncation mapping audio playback timestamps to text word/syllable offsets so mid-sentence barge-in truncates canonical dialogue history and ProvenanceSpan at the exact syllable heard (speech/turn-taking/delivered-boundary-ledger.ts). Off: byte-identical to existing cut-reply-history and word-timings behavior.
export const TASTE2_BOUNDARY_TRUNCATION = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
  context: 'Wave 8 PR 8.1 TASTE2 exact delivered-boundary truncation.',
} as const satisfies FlagSpec;

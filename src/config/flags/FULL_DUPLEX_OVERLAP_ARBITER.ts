import type { FlagSpec } from '../flag-spec.js';

// on: Full-Duplex-Bench v1.5 4-class overlap arbiter (genuine_interrupt | backchannel | side_talk | background_noise) holding the floor on backchannels, side-talk, and ambient noise while yielding <150ms on genuine barge-in (speech/turn-taking/overlap-arbiter.ts). Off: byte-identical to existing barge-in-fastpath and interruption-config behavior.
export const FULL_DUPLEX_OVERLAP_ARBITER = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
  context: 'Wave 8 PR 8.1 full-duplex 4-class overlap arbiter.',
} as const satisfies FlagSpec;

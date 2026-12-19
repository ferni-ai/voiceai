import type { FlagSpec } from '../flag-spec.js';

// On: enables user belief inspection/erasure and semantic turn-signal / barge-in scoring on /api/bth/:userId/sentient/beliefs and /api/bth/:userId/sentient/turn-signals. Off: endpoints return false with byte-identical off behavior.
export const SENTIENT_BELIEF_SOVEREIGNTY = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-01',
  issue: '#5487',
  context:
    'Sentient Mind S5: user belief sovereignty (inspect/forget), rolling session barge-in tracker, and continuous semantic turn-cue scoring.',
} as const satisfies FlagSpec;

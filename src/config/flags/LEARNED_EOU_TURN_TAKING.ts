import type { FlagSpec } from '../flag-spec.js';

export const LEARNED_EOU_TURN_TAKING = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5189',
  context:
    'Enables the learned acoustic+semantic end-of-utterance (EOU) turn-taking adapter for sub-400ms conversational responsiveness.',
} as const satisfies FlagSpec;

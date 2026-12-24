import type { FlagSpec } from '../flag-spec.js';

// on: with TURN_LENGTH=learned|adaptive, the actuator's casual-turn cue names no word count, so the drawn length stands. Read in agents/personas/turn-length.ts.
export const ONE_REPLY_LENGTH = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-24',
  issue: '#6201',
} as const satisfies FlagSpec;

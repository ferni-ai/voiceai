import type { FlagSpec } from '../flag-spec.js';

// on: before each reply, the turn reminder names up to 3 three-word phrases the agent has already said in 2+ of this call's replies (not ones the caller said), and asks for other words; never on a careful, heavy or crisis turn, nothing stored past the call. Read in agents/personas/repeat-aware.ts.
export const REPEAT_AWARE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6571',
} as const satisfies FlagSpec;

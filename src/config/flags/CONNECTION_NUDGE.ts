import type { FlagSpec } from '../flag-spec.js';

// on: a returning caller's happy goodbye may suggest one small reach-out to someone they mentioned warmly on the call (bigger-lives move 1). Needs HAPPY_EXITS. Read in agents/personas/connection-nudge.ts.

export const CONNECTION_NUDGE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6476',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on, with CALLER_CARD: the caller card names up to 5 people close to the caller, by a relation they stated (caller-card/people-stored.ts).
export const CALLER_CARD_PEOPLE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-25',
  issue: '#6251',
} as const satisfies FlagSpec;

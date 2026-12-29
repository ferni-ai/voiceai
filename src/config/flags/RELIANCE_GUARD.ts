import type { FlagSpec } from '../flag-spec.js';

// on: the call sheet's Tone section asks Ferni, once a call and lightly, to show interest in the caller's world when the person model shows heavy use (20+ calls or 10+ hours in 30 days) with at most one person named in 30 days (intelligence/person-model/reliance.ts; award move 14). Read only where the call sheet is (PERSON_MODEL, PERSON_MODEL_READ). Off: the sheet is as before.

export const RELIANCE_GUARD = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6476',
} as const satisfies FlagSpec;

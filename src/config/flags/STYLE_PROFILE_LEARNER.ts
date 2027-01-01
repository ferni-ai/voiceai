import type { FlagSpec } from '../flag-spec.js';

// on: Nightly Dream runs the PAHF + ID-TAP style-profile learner on 7-30 day delayed
// real-world outcomes and writes bogle_users/{uid}/style_profile/current (fail-closed on
// minorHeld or active crisis accounts). Off keeps flag-off behavior byte-identical.
export const STYLE_PROFILE_LEARNER = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#718',
  context: 'Wave 11 PR 11.1 nightly PAHF + ID-TAP style-profile learner',
} as const satisfies FlagSpec;

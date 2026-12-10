import type { FlagSpec } from '../flag-spec.js';

// on: Runs the frozen out-of-band SHIELD + CoMPASS relational integrity supervisor across
// calls, nightly dream_runs, guidance-ranker notes, and style-profile policy updates,
// automatically vetoing engagement-hacking, sycophantic, or isolation-drifting candidates.
// Off keeps flag-off behavior byte-identical.
export const SHIELD_COMPASS_SUPERVISOR = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#718',
  context: 'Wave 11 PR 11.3 frozen SHIELD + CoMPASS relational supervisor and policy veto gate',
} as const satisfies FlagSpec;

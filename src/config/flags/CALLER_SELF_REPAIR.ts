import type { FlagSpec } from '../flag-spec.js';

// on: when the caller corrects themselves ("ten, no wait, fifteen"), the turn reminder says which version counts, and after a tool ran on the old detail, asks for the redo (agents/personas/caller-self-repair.ts). Off: as on main.
export const CALLER_SELF_REPAIR = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#6374',
  context:
    'Arm on the nightly with the self-repair scenarios: keep if the corrected value is used in at least 95% of repairs with no rise in reply gap; else delete.',
} as const satisfies FlagSpec;

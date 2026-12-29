import type { FlagSpec } from '../flag-spec.js';

// on: each crisis script that names 988 or 911 adds one to a monthly count per surface and line (crisis_referral_counts/YYYY-MM; crisis-referral-count.ts, #6495). No words, user id or session id, so members, non-members and minors are all counted. Never touches a reply. Off: nothing is counted.
export const CRISIS_REFERRAL_COUNT = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6495',
} as const satisfies FlagSpec;

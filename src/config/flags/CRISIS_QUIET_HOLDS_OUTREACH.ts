import type { FlagSpec } from '../flag-spec.js';

// on: an outreach trigger published through publishOutreachTrigger (habit, commitment, pattern, trust and session outreach) is skipped while the account is in the CRISIS_QUIET_DAYS window that readRecentCrisis reads (services/outreach/outreach-crisis-quiet.ts). An unreadable record holds it. No crisis reply goes through the publisher. Off: main.

export const CRISIS_QUIET_HOLDS_OUTREACH = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#6544',
} as const satisfies FlagSpec;

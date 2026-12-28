import type { FlagSpec } from '../flag-spec.js';

// on: the after-call follow-up import (FOLLOW_THROUGH_IMPORT) brings the caller's active decisions
// (bogle_users/{uid}/decision_journal, logged with logDecision) into the follow-up record, due on
// their review date, so the call opener asks how the decision turned out once that day comes
// (frontier move 36). Call-only: never texted. Off: no decision is imported, as on main.
export const FOLLOW_THROUGH_DECISIONS = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#6373',
} as const satisfies FlagSpec;

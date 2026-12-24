import type { FlagSpec } from '../flag-spec.js';

// off | on (owner, 2026-12-23): a crisis classifier read that times out is asked once more with
// the same budget. A call's memory hold whose every source is a read with no verdict lifts after
// three later caller turns read a clean none; any real crisis read, a pattern, a stood gate
// decision or a fail-closed escalation keeps it for the rest of the call. Lifts the memory hold
// only: call risk, 988 and transfer are unchanged. Logs counts only (utils/crisis-memory-hold.ts).
export const CRISIS_TIMEOUT_HOLD_RELEASE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: 'TBD',
  context:
    'Keep a call whose only crisis signal was a classifier timeout from saving nothing for the rest of the call, while every real crisis read keeps the hold.',
} as const satisfies FlagSpec;

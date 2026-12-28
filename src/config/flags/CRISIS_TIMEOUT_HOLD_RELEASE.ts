import type { FlagSpec } from '../flag-spec.js';

// off | on (owner, 2026-12-23): a call's memory hold whose every source is a classifier read with
// no verdict lifts after three later caller turns read a clean none; any real crisis read, a
// pattern, a stood gate decision or a fail-closed escalation keeps it for the rest of the call.
// Lifts the in-call memory hold only: the crisis gate's decisions, call risk, 988 and transfer are
// unchanged, and stored writers and shared vision stay held for the call. Keeps turn ids as hashes;
// logs counts only (utils/crisis-memory-hold.ts).
export const CRISIS_TIMEOUT_HOLD_RELEASE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: 'https://github.com/ferni-ai/voiceai/issues/3892',
  context:
    'Keep a call whose only crisis signal was a classifier timeout from saving nothing for the rest of the call, while every real crisis read keeps the hold.',
} as const satisfies FlagSpec;

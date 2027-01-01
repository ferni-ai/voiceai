import type { FlagSpec } from '../flag-spec.js';

// on: a call or text the owner said yes to that the tool held for a better hour (its reply opens "Nothing was dialed yet", deferred-calls.ts: CALL_HOURS_GUARD, a call already set) counts as set, not failed (confirm-thread.ts outcomeOf). With OUTREACH_SERVER_CONFIRM, Ferni is told it is set and when it rings, not "did not go through ... tell them it didn't go through", and a repeat call for it gets "Already set ... not dialed yet" instead of "Already placed ... it went out". Its follow-up closes as unknown, not failed. Prod 12-13 15:45: "Call deferred", then "OUTREACH_SERVER_CONFIRM: the send failed" for a call that rang at 9 the next morning. Off: main.
export const CALL_HELD_NOT_FAILED = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-31',
  context:
    'Keep until a held call on dev or in the owner cohort tells the owner when it will ring and never that it failed; then default on and delete.',
} as const satisfies FlagSpec;

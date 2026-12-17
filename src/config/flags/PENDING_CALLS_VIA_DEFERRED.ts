import type { FlagSpec } from '../flag-spec.js';

// on: a proactive call that can't ring now (a dial that threw, a quiet-hours delay with CALL_HOURS_GUARD off, a future start) waits in deferred_calls, whose per-minute job places it (services/outreach/pending-call-handoff.ts); a call that rang busy or unanswered is 'failed', never redialled. Off: it is saved as a 'pending' scheduled_calls row, which nothing dials. Set it on the agent and the API server together: both write these calls.
export const PENDING_CALLS_VIA_DEFERRED = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-13',
  issue: '#1449',
  context:
    'On after a dev night shows thrown and delayed calls ringing once, inside calling hours.',
} as const satisfies FlagSpec;

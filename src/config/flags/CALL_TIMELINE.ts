import type { FlagSpec } from '../flag-spec.js';

// on: one ordered timeline per call (caller finals, replies heard vs generated, backchannel/opener/laugh/presence clips and their cuts, soft pauses, holds, overlaps, barge-ins, tools, handoffs) written to bogle_users/{uid}/conversations/{conv}/timeline at call end and every 60 s (agents/shared/call-timeline.ts). Only for callers in CALL_TIMELINE_UIDS (comma-separated uids; unset or empty records nobody). Skipped when memory is held and for non-members. Off: no recorder, no writes.
export const CALL_TIMELINE = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#4639',
  context:
    'Extended ahead of the 2027-01-15 flag-expiry lock while memory subsystem consolidates into the frontier ontology.',
} as const satisfies FlagSpec;

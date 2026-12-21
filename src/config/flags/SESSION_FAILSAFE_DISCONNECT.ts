import type { FlagSpec } from '../flag-spec.js';

// on: the job's last-resort session cap really ends the call. At MAX_CALL_MS + 10 minutes the
// agent leaves the room (deleting it first under ROOM_ENDS_WITH_AGENT), which ends the session.
// Off: the 2-hour cap only emits the job's close event, which nothing hears while the call runs
// (agents/gce/session-failsafe.ts).
export const SESSION_FAILSAFE_DISCONNECT = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-14',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4157',
  context:
    'Keep if no call outlives MAX_CALL_MS + 10 minutes and no shorter call is ended by it; else delete.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on (#4585): on a call with crisis risk on record (crisisRiskThisCall, multi-agent/crisis-resume-bypass.ts), a backchannel word said while Ferni's reply is paused (a yes to a safety question) is committed as a turn and answered, not dropped as BACKCHANNEL_NOT_A_TURN; and on any call the resume after a dropped backchannel gives up at its ~3 s cap instead of resuming over a caller still speaking (patches/@livekit__agents@1.11.1.patch). No probe on the session counts as risk. Off: exactly as before.
export const BACKCHANNEL_CRISIS_GUARD = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-01',
  issue: '#4585',
} as const satisfies FlagSpec;

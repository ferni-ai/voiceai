import type { FlagSpec } from '../flag-spec.js';

// on: PauseClock requires continuous quiet below the silence threshold during a breath pause, clearing pauseStartMs on non-quiet mid-utterance frames so soft speech never accumulates as pause time and triggers backchannels over caller words. Read in backchannel-pause-clock.ts; off = existing PauseClock behavior.
export const BACKCHANNEL_QUIET_PAUSE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-07',
  issue: '#4854',
} as const satisfies FlagSpec;

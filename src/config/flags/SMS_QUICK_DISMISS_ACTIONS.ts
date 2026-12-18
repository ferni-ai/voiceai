import type { FlagSpec } from '../flag-spec.js';

// on: deterministic SMS quick-dismiss (done/drop/snooze/drop all/numbered selection) within 24h
// of a morning-brief, follow-up, or reminder text; runs in twilio-webhooks.ts after crisis screen
// and STOP/HELP and before smsMemberReply, even when SMS_REPLY=off. Owner 'outreach' (comms).
// off: byte-identical parity with main.
export const SMS_QUICK_DISMISS_ACTIONS = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/3682',
  context:
    'Wave 0 PR C0.2 deterministic SMS quick-dismiss for texted tasks, follow-ups, and commitments.',
} as const satisfies FlagSpec;

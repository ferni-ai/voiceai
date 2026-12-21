import type { FlagSpec } from '../flag-spec.js';

// on: a personal voicemail Ferni leaves on someone's behalf passes on what the user wants the person to hear, the way they meant it ("tell her I love her" is said warmly, not read out as a reason for calling), and says "it's nothing urgent" only for a check-in or a call with no stated aim whose words carry no clock ("the flight lands at 5" never gets it) (agents/outbound-call/voicemail-message.ts). The orchestrator also stops building the enriched message it never used, a model call before dialing. Off: the voicemail and the dial path are main's. Read on both sides: the server (dial path) and the LiveKit agent (voicemail).
export const CALL_VOICEMAIL_THEIR_WORDS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-02-27',
  issue: '#4474',
} as const satisfies FlagSpec;

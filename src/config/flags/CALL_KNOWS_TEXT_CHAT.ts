import type { FlagSpec } from '../flag-spec.js';

// On: a call knows what the member and Ferni said by text or email in the last 24 h (the call-start
// awareness, multi-agent/typed-chat-awareness.ts). Only for the proven owner on the line, never in
// the 14 days after a crisis, never a message about a topic they asked Ferni to forget, and nothing
// when any of that can't be read in time. Off: nothing is read.
// Turn on only where the web server already runs CRISIS_TYPED_RECORD=on: until then a crisis by text
// is on no record, and only the pattern check on the messages themselves keeps this quiet.
export const CALL_KNOWS_TEXT_CHAT = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-29',
  issue: '#3682',
} as const satisfies FlagSpec;

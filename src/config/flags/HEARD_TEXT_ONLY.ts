import type { FlagSpec } from '../flag-spec.js';

// on: a reply the caller cut off is committed to the chat and the transcript as only the words its playout covered (the call-alert playout measure, at LiveKit's caption pace), ending in "[cut off]"; say() replies too, which LiveKit otherwise commits whole (heard-text.ts, #4663). With CUT_REPLY_IN_HISTORY on, the unheard rest stays its own marked note, once. Off: LiveKit's committed text, as before.
export const HEARD_TEXT_ONLY = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-03',
  issue: '#4663',
  context:
    'On dev first; turn on only if cut replies stop being repeated as said (TOLD_THIS_CALL, CUT_REPLY_REPEATED) and the crisis and turn-path suites hold; else delete.',
} as const satisfies FlagSpec;

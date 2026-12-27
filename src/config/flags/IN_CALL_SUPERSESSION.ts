import type { FlagSpec } from '../flag-spec.js';

// On: attaches a session-scoped in-call contradiction & life-update supersession overlay to RecallSnapshot in loadRecallSnapshot (src/memory/recall/in-call-supersession.ts). Off: loadRecallSnapshot omits the overlay.
export const IN_CALL_SUPERSESSION = {
  default: 'off',
  owner: 'memory',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'Wave 5C (#3682): session-scoped in-call contradiction supersession overlay; keep off until live recall cutover gates pass.',
} as const satisfies FlagSpec;

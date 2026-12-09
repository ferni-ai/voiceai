import type { FlagSpec } from '../flag-spec.js';

// On: routes pondering, commitment-push, outreach-jobs, and R2 cue-waker through the unified
// fail-closed ProactiveDispatchGate (hard safety blocks, circadian quiet hours, anti-nagging
// caps, exponential backoff, calibrated confidence floor). Off: byte-identical legacy behavior.
export const PROACTIVE_DISPATCH_GATE = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#3682',
  context:
    'PR 5.3 Wave 5 (#3682): unified ProactiveDispatchGate across pondering, commitment-push, outreach-jobs, and cue-waker; keep off until Wave 5 eval gates pass.',
} as const satisfies FlagSpec;

import type { FlagSpec } from '../flag-spec.js';

// on: a finding reported as looked up ("it turns out he ...", "according to the news", "I found out", "from what I read") and a past "I checked" stand only on a look-up tool run since the caller spoke; otherwise the action-claim guard says an honest line in their place and drops what they "found" (agents/personas/grounded-findings.ts, announced-check.ts). The honesty rule also tells Ferni to hedge, or say he doesn't know, about a real person he hasn't looked up. Off: exactly as before.
export const GROUNDED_FINDINGS = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-06-17',
  issue: 'https://github.com/ferni-ai/voiceai/issues/3062',
  context:
    'Keep if calls with it on show no finding stated without a look-up and no rise in honest-line rewrites of plain speech; else delete.',
} as const satisfies FlagSpec;

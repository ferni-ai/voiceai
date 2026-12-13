import type { FlagSpec } from '../flag-spec.js';

// on: enables ActionGate-gated LiveKit SIP 3-way warm conference patch-in once a live
// human representative answers an outbound call (src/services/outreach/conference-call-manager.ts).
// Off: preserves existing single-leg outbound call handling byte-identically.
export const THREE_WAY_WARM_PATCH = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/2778',
  context:
    'Wave 10 PR 10.4: ActionGate-gated LiveKit SIP 3-way warm conference patch-in; promote or delete by expiry.',
} as const satisfies FlagSpec;

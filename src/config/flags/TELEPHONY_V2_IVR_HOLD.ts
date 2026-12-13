import type { FlagSpec } from '../flag-spec.js';

// on: enables Telephony v2 DTMF IVR menu navigation, hold-music/loop detection (pausing
// LLM token burn while on hold and waking on live human speech), Negotiation Mandate
// Contracts, and strict zero-owner-capability stripping on outbound callee sessions
// (src/agents/outbound-call/{dtmf-ivr-navigator,hold-music-detector,mandate-contract}.ts).
// Off: preserves existing outbound-call paths byte-identically.
export const TELEPHONY_V2_IVR_HOLD = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/2778',
  context:
    'Wave 10 PR 10.4: Telephony v2 DTMF IVR navigation, hold-music detection, mandate contracts, and callee capability stripping; promote or delete by expiry.',
} as const satisfies FlagSpec;

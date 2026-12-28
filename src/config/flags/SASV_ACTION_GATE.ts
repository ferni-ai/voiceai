import type { FlagSpec } from '../flag-spec.js';

// on: requires continuous ECAPA-TDNN + SSL-AASIST SASV verification (with noisy-line FaceID/passkey
// fallback) inside UnifiedActionGate for T1-T3 actions.
// Off: preserves existing ActionGate speaker checks byte-identically.
export const SASV_ACTION_GATE = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/1212',
  context:
    'Wave 12 PR 12.3: enable owner-first once S5 ASVspoof 5 EER <= 1.5% and noisy-line fallback soak green; promote or delete by expiry.',
} as const satisfies FlagSpec;

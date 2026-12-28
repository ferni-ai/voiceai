import type { FlagSpec } from '../flag-spec.js';

// on: enables CADV acoustic source separation, dynamic primary-speaker CAM++ threshold,
// and ASR semantic command auditing on incoming turns and ActionGate checks.
// Off: preserves existing audio/action behavior byte-identically.
export const CADV_AUDIO_FIREWALL = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/1212',
  context:
    'Wave 12 PR 12.3: enable owner-first once S5 AudioAgentSecurity/AudioHijack ASR <= 2% soaks green; promote or delete by expiry.',
} as const satisfies FlagSpec;

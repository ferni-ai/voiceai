import type { FlagSpec } from '../flag-spec.js';

// On: enables acoustic-prosody mismatch evaluation over voice-mismatch.ts on POST /api/ambient-mode/prosody-affect (endpoint-only; live voice-loop client wiring to follow). Off: endpoint returns false with byte-identical off behavior.
export const FRONTIER_PROSODY_INCONGRUENCE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-05-31',
  issue: '#5487',
  context:
    'Beyond-Frontier 2027 PR B: endpoint-only acoustic-prosody adapter over voice-mismatch.ts (pitch variance, rate, sighs, pauses, loudness) with safety-hold suppression.',
} as const satisfies FlagSpec;

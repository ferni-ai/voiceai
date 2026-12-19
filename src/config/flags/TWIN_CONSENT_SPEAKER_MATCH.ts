import type { FlagSpec } from '../flag-spec.js';

// on (with TWIN_VOICE_CONSENT): a passing consent reading keeps a neural speaker print, and voice samples that don't match it are refused before they are stored (custom-agent/domain/consent-speaker.ts).
export const TWIN_CONSENT_SPEAKER_MATCH = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-19',
  issue: '#5596',
  context: 'Calibrate the match threshold on real voices on dev before prod.',
} as const satisfies FlagSpec;

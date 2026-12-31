import type { FlagSpec } from '../flag-spec.js';

// on: saveVoiceProfile refuses a voiceprint with no recorded consent, and web and phone enrollment refuse before any audio is collected (services/voice/voiceprint-consent.ts). Nothing can give consent yet, so on closes enrollment.
export const VOICEPRINT_CONSENT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-26',
  issue: '#6313',
  context: 'Promote with the spoken-consent step and screen, once Seth approves the statement.',
} as const satisfies FlagSpec;

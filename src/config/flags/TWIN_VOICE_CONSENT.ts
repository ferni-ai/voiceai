import type { FlagSpec } from '../flag-spec.js';

// on: the consent routes run. The person whose voice will be cloned reads a statement with the account's names, the server's date and three check words, and the reading is transcribed and scored before it counts (custom-agent/use-cases/voice-consent-session.ts).
export const TWIN_VOICE_CONSENT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-12',
  issue: '#5166',
  context: 'Promote with the recording screen once dev readings pass and refusals read as clear.',
} as const satisfies FlagSpec;

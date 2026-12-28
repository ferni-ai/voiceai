import type { FlagSpec } from '../flag-spec.js';

// on: routes concierge business calls (reservations, healthcare appointments, service/hotel quotes) through the live OnBehalfCallOrchestrator (LiveKit SIP / Twilio) instead of returning CONCIERGE_CANT_CALL. Off: honest CONCIERGE_CANT_CALL refusal.
export const CONCIERGE_LIVE_CALLS = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/5344',
  context:
    'Bridges concierge domain tools and PhoneCaller into the live OnBehalfCallOrchestrator behind spoken owner confirmation; keep after dev/prod soak.',
} as const satisfies FlagSpec;

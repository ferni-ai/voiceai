import type { FlagSpec } from '../flag-spec.js';

// on: once the call's farewell is said (call-farewell.ts markFarewell), the music queue is
// dropped and the playing track is ducked, so no next track starts after Ferni's goodbye
// (agents/shared/music-at-goodbye.ts). Off: the queue keeps advancing until the call ends.
export const MUSIC_ENDS_AT_GOODBYE = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#4843',
  context:
    'Turn on in dev with CALL_WRAP_UP; keep once a music-call-ends night shows no "playing next in queue" after CALL_WRAP_UP farewell said.',
} as const satisfies FlagSpec;

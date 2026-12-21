import type { FlagSpec } from '../flag-spec.js';

// on: a web call leaves a room Ferni has been gone from for 3 minutes and shows the usual "call dropped" notice (apps/web/src/services/empty-room-watch.ts); off = the app stays in the room until the caller hangs up. Prod 2026-12-13: a room stayed open 13 hours. Web side: VITE_EMPTY_ROOM_HANGUP.
export const WEB_EMPTY_ROOM_HANGUP = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-13',
  issue: '#5212',
} as const satisfies FlagSpec;

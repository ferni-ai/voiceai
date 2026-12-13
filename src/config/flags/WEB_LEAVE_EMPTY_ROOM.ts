import type { FlagSpec } from '../flag-spec.js';

// on: a web call hangs up once Ferni has been gone from the room for 2 minutes and shows the usual "call dropped" notice with Try again (apps/web/src/services/empty-room-leave.ts); off = the app stays in the room until the caller hangs up. Prod 2026-12-13: the app sat alone in a room for 10 hours after Ferni left. Web side: VITE_WEB_LEAVE_EMPTY_ROOM.
export const WEB_LEAVE_EMPTY_ROOM = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-13',
  issue: '#5210',
} as const satisfies FlagSpec;

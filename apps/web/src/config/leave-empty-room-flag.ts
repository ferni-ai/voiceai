/**
 * Leave-empty-room flag (WEB_LEAVE_EMPTY_ROOM). Off by default.
 *
 * When on, a call hangs up once Ferni has been gone from the room for
 * EMPTY_ROOM_LEAVE_MS (services/empty-room-leave.ts), and the caller sees the
 * usual "call dropped" notice with Try again. Prod 2026-12-13 (#5210): Ferni
 * left at 04:38 UTC and the app stayed in the room alone, mic on, for 10 hours.
 * Turn it on for a build with VITE_WEB_LEAVE_EMPTY_ROOM=true, or for one
 * browser with localStorage `ferni:flag:web-leave-empty-room` = 'true'
 * ('false' forces it off on a build that has it on).
 *
 * @module config/leave-empty-room-flag
 */

import { createLogger } from '../utils/logger.js';

const log = createLogger('LeaveEmptyRoomFlag');

export const LEAVE_EMPTY_ROOM_STORAGE_KEY = 'ferni:flag:web-leave-empty-room';

export function isLeaveEmptyRoomOn(): boolean {
  try {
    const override = localStorage.getItem(LEAVE_EMPTY_ROOM_STORAGE_KEY);
    if (override === 'true') return true;
    if (override === 'false') return false;
  } catch (error) {
    log.debug('localStorage unavailable for the leave-empty-room flag', {
      error: String(error),
    });
  }
  return import.meta.env.VITE_WEB_LEAVE_EMPTY_ROOM === 'true';
}

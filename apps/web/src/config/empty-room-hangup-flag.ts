/**
 * Empty-room hang-up flag. Off by default.
 *
 * When on, the app leaves a call room once Ferni has been gone from it for a
 * few minutes (services/empty-room-watch.ts), and shows the usual "call
 * dropped" notice with Try again. Prod 2026-12-13: the app held a room open
 * for 13 hours with only the caller in it, which also blocked the "no live
 * calls" check before a prod flag change.
 *
 * Turn it on for a build with VITE_EMPTY_ROOM_HANGUP=true, or for one browser
 * with localStorage `ferni:flag:empty-room-hangup` = 'true' ('false' forces it
 * off on a build that has it on).
 */

export const EMPTY_ROOM_HANGUP_STORAGE_KEY = 'ferni:flag:empty-room-hangup';

export function isEmptyRoomHangupOn(): boolean {
  try {
    const override = localStorage.getItem(EMPTY_ROOM_HANGUP_STORAGE_KEY);
    if (override === 'true') return true;
    if (override === 'false') return false;
  } catch {
    // Storage blocked (private mode, sandboxed frame): fall back to the build flag.
  }
  return import.meta.env.VITE_EMPTY_ROOM_HANGUP === 'true';
}

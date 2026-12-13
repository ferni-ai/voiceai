/**
 * Empty Room Leave
 *
 * Hangs up a call that Ferni has left for good, so the app never holds a room
 * open alone. Prod 2026-12-13 (#5210): Ferni's session ended at 04:38 UTC and
 * the app stayed in the room by itself, mic published, until 14:44 UTC. The
 * reconnect prompt (agent-drop-watch.ts) only asks; nobody was there to answer.
 *
 * When the last agent leaves and none is back within EMPTY_ROOM_LEAVE_MS, the
 * room is disconnected without the hang-up mark, so the connection service
 * treats it exactly like a room the server closed: the usual cleanup, then the
 * app's "call dropped" notice with Try again. The wait starts when the last
 * agent leaves; an agent back in the room when it ends (a re-dispatch, a
 * Reconnect) keeps the call. It never acts once the user is hanging up or the
 * room is down, and a room that is reconnecting when the wait ends is checked
 * again until it settles.
 *
 * Off unless WEB_LEAVE_EMPTY_ROOM is on (config/leave-empty-room-flag.ts).
 */

import { isLeaveEmptyRoomOn } from '../config/leave-empty-room-flag.js';
import { createLogger } from '../utils/logger.js';
import { isAgentParticipant, type PresenceParticipant } from './agent-presence.js';

const log = createLogger('EmptyRoomLeave');

/** How long the room may be without Ferni before the call hangs up. */
export const EMPTY_ROOM_LEAVE_MS = 120_000;
/** A room still reconnecting when the wait ends is checked again this often. */
export const EMPTY_ROOM_RECHECK_MS = 5_000;

export interface EmptyRoom {
  state: string;
  remoteParticipants: Map<string, PresenceParticipant>;
  on(
    event: 'participantDisconnected',
    callback: (participant: PresenceParticipant) => void
  ): unknown;
  off(
    event: 'participantDisconnected',
    callback: (participant: PresenceParticipant) => void
  ): unknown;
  disconnect(): Promise<void>;
}

export interface EmptyRoomDeps {
  /** True once the user has started hanging up. */
  userHangingUp: () => boolean;
  leaveAfterMs?: number;
  enabled?: () => boolean;
}

/**
 * Leave `room` once it has had no agent for `leaveAfterMs`. Returns the cleanup
 * function; the connection service runs it on hang-up and on every room teardown.
 */
export function leaveEmptyRoom(room: EmptyRoom, deps: EmptyRoomDeps): () => void {
  if (!(deps.enabled ?? isLeaveEmptyRoomOn)()) return () => undefined;
  const leaveAfterMs = deps.leaveAfterMs ?? EMPTY_ROOM_LEAVE_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancelTimer = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const agentHere = (): boolean => [...room.remoteParticipants.values()].some(isAgentParticipant);
  const leave = (): void => {
    timer = null;
    if (deps.userHangingUp() || room.state === 'disconnected' || agentHere()) return;
    if (room.state !== 'connected') {
      timer = setTimeout(leave, EMPTY_ROOM_RECHECK_MS);
      return;
    }
    log.warn('Ferni has been gone from the call; leaving the room', { leaveAfterMs });
    room.disconnect().catch((err: unknown) => log.warn('Leaving the empty room failed', err));
  };

  const onLeave = (participant: PresenceParticipant): void => {
    if (!isAgentParticipant(participant) || agentHere()) return;
    cancelTimer();
    timer = setTimeout(leave, leaveAfterMs);
  };

  room.on('participantDisconnected', onLeave);
  return () => {
    cancelTimer();
    room.off('participantDisconnected', onLeave);
  };
}

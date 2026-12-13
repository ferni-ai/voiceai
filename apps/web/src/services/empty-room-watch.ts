/**
 * Empty Room Watch
 *
 * Leaves a call room once Ferni has been gone from it for `limitMs`, so a
 * caller who walked away from a dead call doesn't hold the room open for
 * hours. Prod 2026-12-13: the app sat in a room with only the caller for 13
 * hours, until the app was closed.
 *
 * The agent-drop prompt (agent-drop-watch.ts) still offers Reconnect at once;
 * this is the backstop when nobody answers it, or when it is off.
 *
 * Starts counting when the watch is installed with no agent in the room (the
 * connect attempt's own 15 s wait normally ends that case first) and whenever
 * the agent leaves; an agent arriving stops the count. While the room is
 * reconnecting the count restarts, since LiveKit gives up on its own; a room
 * already disconnected stops the watch. Leaving
 * is a plain `room.disconnect()`: the connection service's unexpected-drop
 * path then cleans up and the app shows its "call dropped" notice.
 * Off unless the empty-room hang-up flag is on.
 */

import { isEmptyRoomHangupOn } from '../config/empty-room-hangup-flag.js';
import { createLogger } from '../utils/logger.js';
import {
  findAgentParticipant,
  isAgentParticipant,
  type PresenceParticipant,
} from './agent-presence.js';

const log = createLogger('EmptyRoomWatch');

/** How long the caller may be alone in the room before the app leaves it. */
export const EMPTY_ROOM_LIMIT_MS = 3 * 60_000;

type ParticipantEvent = 'participantConnected' | 'participantDisconnected';

export interface EmptyRoomRoom {
  state: string;
  remoteParticipants: Map<string, PresenceParticipant>;
  on(event: ParticipantEvent, callback: (participant: PresenceParticipant) => void): unknown;
  off(event: ParticipantEvent, callback: (participant: PresenceParticipant) => void): unknown;
  disconnect(): Promise<void>;
}

export interface EmptyRoomDeps {
  /** True once the user has started hanging up. */
  userHangingUp: () => boolean;
  limitMs?: number;
  enabled?: () => boolean;
}

/** Watch `room` and leave it once Ferni has been gone for the limit. Returns the cleanup. */
export function watchEmptyRoom(room: EmptyRoomRoom, deps: EmptyRoomDeps): () => void {
  if (!(deps.enabled ?? isEmptyRoomHangupOn)()) return () => undefined;
  const limitMs = deps.limitMs ?? EMPTY_ROOM_LIMIT_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let done = false;

  const cancel = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const start = (): void => {
    cancel();
    timer = setTimeout(expire, limitMs);
  };
  function expire(): void {
    timer = null;
    if (done || deps.userHangingUp() || findAgentParticipant(room)) return;
    if (room.state === 'disconnected') {
      done = true; // already left the room: nothing more to watch
      return;
    }
    if (room.state !== 'connected') return start(); // reconnecting: LiveKit ends it or we recheck
    done = true;
    log.warn('Ferni has been gone from the call; leaving the room', { limitMs });
    room.disconnect().catch((err: unknown) => log.warn('Leaving the empty room failed', err));
  }
  const onLeave = (participant: PresenceParticipant): void => {
    if (!done && isAgentParticipant(participant) && !findAgentParticipant(room)) start();
  };
  const onJoin = (participant: PresenceParticipant): void => {
    if (isAgentParticipant(participant)) cancel();
  };

  room.on('participantDisconnected', onLeave);
  room.on('participantConnected', onJoin);
  if (!findAgentParticipant(room)) start();
  return () => {
    cancel();
    done = true;
    room.off('participantDisconnected', onLeave);
    room.off('participantConnected', onJoin);
  };
}

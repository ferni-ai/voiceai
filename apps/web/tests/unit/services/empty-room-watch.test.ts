/**
 * Empty-room hang-up (flag ferni:flag:empty-room-hangup). Prod 2026-12-13: the
 * app held a call room open for 13 hours with only the caller in it. The app
 * now leaves a room Ferni has been gone from for the limit, and never while
 * he is here, while the user is hanging up, or with the flag off.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_ROOM_LIMIT_MS,
  watchEmptyRoom,
  type EmptyRoomRoom,
} from '../../../src/services/empty-room-watch.js';
import { EMPTY_ROOM_HANGUP_STORAGE_KEY } from '../../../src/config/empty-room-hangup-flag.js';
import type { PresenceParticipant } from '../../../src/services/agent-presence.js';

const mockState: Record<string, unknown> = {
  userName: 'Test User',
  deviceId: 'test-device-123',
  selectedPersona: { id: 'ferni', name: 'Ferni' },
  isMuted: false,
};
vi.mock('../../../src/state/app.state.js', () => ({
  appState: { getState: () => mockState, get: (key: string) => mockState[key] },
  setConnectionState: vi.fn(),
  updateAuthState: vi.fn(),
}));
vi.mock('../../../src/utils/logger.js', () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

type Handler = (participant: PresenceParticipant) => void;
const AGENT: PresenceParticipant = { identity: 'agent-1', isAgent: true };
const OTHER: PresenceParticipant = { identity: 'listener', isAgent: false };

function createRoom(withAgent: boolean) {
  const handlers = new Map<string, Set<Handler>>();
  const room = {
    state: 'connected',
    remoteParticipants: new Map<string, PresenceParticipant>(withAgent ? [['agent-1', AGENT]] : []),
    disconnect: vi.fn(async () => {
      room.state = 'disconnected';
    }),
    on: vi.fn((event: string, cb: Handler) => {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)?.add(cb);
      return room;
    }),
    off: vi.fn((event: string, cb: Handler) => {
      handlers.get(event)?.delete(cb);
      return room;
    }),
    agentLeaves() {
      room.remoteParticipants.delete('agent-1');
      for (const cb of [...(handlers.get('participantDisconnected') ?? [])]) cb(AGENT);
    },
    agentReturns() {
      room.remoteParticipants.set('agent-1', AGENT);
      for (const cb of [...(handlers.get('participantConnected') ?? [])]) cb(AGENT);
    },
  };
  return room satisfies EmptyRoomRoom;
}

const on = { userHangingUp: () => false, enabled: () => true };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('watchEmptyRoom', () => {
  it('leaves the room once Ferni has been gone for the limit', () => {
    const room = createRoom(true);
    watchEmptyRoom(room, on);
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS - 1);
    expect(room.disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });

  it('leaves a room Ferni never joined', () => {
    const room = createRoom(false);
    watchEmptyRoom(room, on);
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });

  it('stays while Ferni is in the room, however long the call', () => {
    const room = createRoom(true);
    watchEmptyRoom(room, on);
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS * 20);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('stays when Ferni comes back before the limit (agent swap, handoff)', () => {
    const room = createRoom(true);
    watchEmptyRoom(room, on);
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS / 2);
    room.agentReturns();
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS * 2);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('ignores a participant that is not the agent leaving', () => {
    const room = createRoom(true);
    watchEmptyRoom(room, on);
    room.remoteParticipants.set('listener', OTHER);
    room.remoteParticipants.delete('listener');
    room.on.mock.calls
      .filter(([event]) => event === 'participantDisconnected')
      .forEach(([, cb]) => cb(OTHER));
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS * 2);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('waits out a reconnect instead of leaving mid-reconnect', () => {
    const room = createRoom(true);
    watchEmptyRoom(room, on);
    room.agentLeaves();
    room.state = 'reconnecting';
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
    room.state = 'connected';
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });

  it('stops, and schedules nothing more, once the room is already disconnected', () => {
    const room = createRoom(true);
    watchEmptyRoom(room, on);
    room.agentLeaves();
    room.state = 'disconnected';
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS);
    expect(vi.getTimerCount()).toBe(0);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('does nothing once the user is hanging up, or after cleanup', () => {
    const hangingUp = createRoom(true);
    watchEmptyRoom(hangingUp, { ...on, userHangingUp: () => true });
    hangingUp.agentLeaves();
    const cleanedUp = createRoom(true);
    const stop = watchEmptyRoom(cleanedUp, on);
    cleanedUp.agentLeaves();
    stop();
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS * 2);
    expect(hangingUp.disconnect).not.toHaveBeenCalled();
    expect(cleanedUp.disconnect).not.toHaveBeenCalled();
  });

  it('is off by default: the room stays open', () => {
    const room = createRoom(false);
    watchEmptyRoom(room, { userHangingUp: () => false });
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS * 2);
    expect(room.disconnect).not.toHaveBeenCalled();
    expect(room.on).not.toHaveBeenCalled();
  });

  it('turns on for one browser with the storage flag', () => {
    localStorage.setItem(EMPTY_ROOM_HANGUP_STORAGE_KEY, 'true');
    const room = createRoom(false);
    watchEmptyRoom(room, { userHangingUp: () => false });
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });
});

// The real connection service: the watch is on every call's room, and leaving
// goes through the unexpected-drop path, so the app shows "call dropped".
describe('connection service', () => {
  function liveKitRoom() {
    const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const emit = (event: string, ...args: unknown[]): void => {
      for (const cb of [...(handlers.get(event) ?? [])]) cb(...args);
    };
    const room = {
      state: 'disconnected',
      name: 'voice-1',
      localParticipant: {
        identity: 'me',
        setMicrophoneEnabled: vi.fn(async () => undefined),
        getTrackPublications: vi.fn(() => []),
        publishData: vi.fn(),
      },
      remoteParticipants: new Map<string, unknown>([
        ['agent-1', { ...AGENT, audioTrackPublications: new Map() }],
      ]),
      connect: vi.fn(async () => {
        room.state = 'connected';
      }),
      // Like LiveKit: a client-side disconnect still emits 'disconnected'
      disconnect: vi.fn(async () => {
        room.state = 'disconnected';
        emit('disconnected', 1);
      }),
      on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
        if (!handlers.has(event)) handlers.set(event, new Set());
        handlers.get(event)?.add(cb);
        return room;
      }),
      off: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
        handlers.get(event)?.delete(cb);
        return room;
      }),
      agentLeaves() {
        room.remoteParticipants.delete('agent-1');
        emit('participantDisconnected', AGENT);
      },
    };
    return room;
  }

  async function connectedCall(flagOn: boolean) {
    vi.useRealTimers();
    vi.resetModules();
    if (flagOn) localStorage.setItem(EMPTY_ROOM_HANGUP_STORAGE_KEY, 'true');
    const room = liveKitRoom();
    (window as unknown as { LiveKit: unknown }).LiveKit = {
      Room: vi.fn(function () {
        return room;
      }),
      RoomEvent: {},
      Track: { Kind: { Audio: 'audio', Video: 'video' } },
    };
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ token: 't', url: 'wss://lk.example', room: 'voice-1', username: 'u' }),
    })) as unknown as typeof fetch;
    const { connectionService } = await import('../../../src/services/connection.service.js');
    const onUnexpectedDisconnect = vi.fn();
    connectionService.setCallbacks({ onUnexpectedDisconnect });
    await expect(connectionService.connect()).resolves.toBe(true);
    vi.useFakeTimers();
    return { room, service: connectionService, onUnexpectedDisconnect };
  }

  it('leaves the room and reports the drop once Ferni has been gone for the limit', async () => {
    const { room, service, onUnexpectedDisconnect } = await connectedCall(true);
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
    expect(onUnexpectedDisconnect).toHaveBeenCalledTimes(1);
    expect(service.getRoom()).toBeNull();
  });

  it('keeps the room with the flag off (the 13-hour room)', async () => {
    const { room, onUnexpectedDisconnect } = await connectedCall(false);
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LIMIT_MS * 10);
    expect(room.disconnect).not.toHaveBeenCalled();
    expect(onUnexpectedDisconnect).not.toHaveBeenCalled();
  });
});

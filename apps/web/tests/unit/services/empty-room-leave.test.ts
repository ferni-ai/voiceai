/**
 * Leave the empty room (flag ferni:flag:web-leave-empty-room, #5210). Prod
 * 2026-12-13: Ferni left at 04:38 UTC and the app stayed in the room alone, mic
 * on, until 14:44 UTC. Once Ferni has been gone EMPTY_ROOM_LEAVE_MS, the call
 * leaves the room and the app hears it as a dropped call (its usual notice).
 * Never while an agent is back, after a hang-up, or with the flag off.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_ROOM_LEAVE_MS,
  EMPTY_ROOM_RECHECK_MS,
  leaveEmptyRoom,
  type EmptyRoom,
} from '../../../src/services/empty-room-leave.js';
import {
  LEAVE_EMPTY_ROOM_STORAGE_KEY,
  isLeaveEmptyRoomOn,
} from '../../../src/config/leave-empty-room-flag.js';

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

type Handler = (...args: unknown[]) => void;
const AGENT = { identity: 'agent-1', isAgent: true, audioTrackPublications: new Map() };

function createRoom() {
  const handlers = new Map<string, Set<Handler>>();
  const room = {
    state: 'disconnected',
    name: 'voice-1',
    localParticipant: {
      identity: 'me',
      setMicrophoneEnabled: vi.fn(async () => undefined),
      getTrackPublications: vi.fn(() => []),
      publishData: vi.fn(),
    },
    remoteParticipants: new Map<string, unknown>([['agent-1', AGENT]]),
    connect: vi.fn(async () => {
      room.state = 'connected';
    }),
    // Like livekit-client: a client disconnect fires 'disconnected' (CLIENT_INITIATED = 1).
    disconnect: vi.fn(async () => {
      room.state = 'disconnected';
      room.emit('disconnected', 1);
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
    emit(event: string, ...args: unknown[]) {
      for (const cb of [...(handlers.get(event) ?? [])]) cb(...args);
    },
    agentLeaves() {
      room.remoteParticipants.delete('agent-1');
      room.emit('participantDisconnected', AGENT);
    },
    agentReturns() {
      room.remoteParticipants.set('agent-1', AGENT);
      room.emit('participantConnected', AGENT);
    },
  };
  return room;
}

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('leaveEmptyRoom', () => {
  function watch(overrides: { hangingUp?: boolean; enabled?: boolean } = {}) {
    const room = createRoom();
    room.state = 'connected';
    const stop = leaveEmptyRoom(room as unknown as EmptyRoom, {
      userHangingUp: () => overrides.hangingUp ?? false,
      enabled: () => overrides.enabled ?? true,
    });
    return { room, stop };
  }

  beforeEach(() => vi.useFakeTimers());

  it('leaves the room once Ferni has been gone for the whole wait', () => {
    const { room } = watch();
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS - 1);
    expect(room.disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });

  it('waits two minutes', () => {
    expect(EMPTY_ROOM_LEAVE_MS).toBe(120_000);
  });

  it('a room reconnecting when the wait ends is left once it is back, not given up on', () => {
    const { room } = watch();
    room.agentLeaves();
    room.state = 'reconnecting';
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
    room.state = 'connected';
    vi.advanceTimersByTime(EMPTY_ROOM_RECHECK_MS);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });

  it('the wait starts when the last agent leaves, not the first', () => {
    const { room } = watch();
    const other = { identity: 'agent-2', isAgent: true };
    room.remoteParticipants.set('agent-2', other);
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS - 10_000);
    room.remoteParticipants.delete('agent-2');
    room.emit('participantDisconnected', other);
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS - 1);
    expect(room.disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });

  it('stays when an agent comes back before the wait ends', () => {
    const { room } = watch();
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS / 2);
    room.agentReturns();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS * 2);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('starts the wait over when Ferni leaves again after coming back', () => {
    const { room } = watch();
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS - 10);
    room.agentReturns();
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS - 1);
    expect(room.disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });

  it('stays while another agent is still in the room', () => {
    const { room } = watch();
    room.remoteParticipants.set('agent-2', { identity: 'agent-2', isAgent: true });
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('ignores a caller-side participant leaving', () => {
    const { room } = watch();
    room.emit('participantDisconnected', { identity: 'guest', isAgent: false });
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('a guest leaving during the wait does not start it over', () => {
    const { room } = watch();
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS - 20_000);
    room.emit('participantDisconnected', { identity: 'guest', isAgent: false });
    vi.advanceTimersByTime(20_000);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the user is already hanging up', () => {
    const { room } = watch({ hangingUp: true });
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('does nothing once the room is already down', () => {
    const { room } = watch();
    room.agentLeaves();
    room.state = 'disconnected';
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0); // and stops checking
  });

  it('does nothing after its cleanup runs', () => {
    const { room, stop } = watch();
    room.agentLeaves();
    stop();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
  });

  it('listens to nothing while the flag is off', () => {
    const { room } = watch({ enabled: false });
    expect(room.on).not.toHaveBeenCalled();
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
  });
});

describe('isLeaveEmptyRoomOn', () => {
  it('is off by default, and follows the per-browser switch', () => {
    expect(isLeaveEmptyRoomOn()).toBe(false);
    localStorage.setItem(LEAVE_EMPTY_ROOM_STORAGE_KEY, 'true');
    expect(isLeaveEmptyRoomOn()).toBe(true);
    localStorage.setItem(LEAVE_EMPTY_ROOM_STORAGE_KEY, 'false');
    expect(isLeaveEmptyRoomOn()).toBe(false);
  });
});

// The real connection service: the room is left, and the app hears a dropped call.
describe('connection service', () => {
  let room: ReturnType<typeof createRoom>;
  let service: typeof import('../../../src/services/connection.service.js').connectionService;

  async function connectedCall(flagOn = true) {
    vi.resetModules();
    if (flagOn) localStorage.setItem(LEAVE_EMPTY_ROOM_STORAGE_KEY, 'true');
    room = createRoom();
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
    service = (await import('../../../src/services/connection.service.js')).connectionService;
    const onUnexpectedDisconnect = vi.fn();
    service.setCallbacks({ onUnexpectedDisconnect });
    await expect(service.connect()).resolves.toBe(true);
    vi.useFakeTimers();
    return onUnexpectedDisconnect;
  }

  it('leaves a call Ferni has left, and reports it as a dropped call', async () => {
    const onUnexpectedDisconnect = await connectedCall();
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
    expect(onUnexpectedDisconnect).toHaveBeenCalledExactlyOnceWith('1');
  });

  it('stays in the room with the flag off', async () => {
    const onUnexpectedDisconnect = await connectedCall(false);
    room.agentLeaves();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).not.toHaveBeenCalled();
    expect(onUnexpectedDisconnect).not.toHaveBeenCalled();
  });

  it('a hang-up stops the wait: the room is left once, as a hang-up', async () => {
    const onUnexpectedDisconnect = await connectedCall();
    room.agentLeaves();
    await service.disconnect();
    vi.advanceTimersByTime(EMPTY_ROOM_LEAVE_MS);
    expect(room.disconnect).toHaveBeenCalledTimes(1);
    expect(onUnexpectedDisconnect).not.toHaveBeenCalled();
  });
});

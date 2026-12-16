import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/logger.js', () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import {
  encodeTurnTrace,
  GLASS_TO_GLASS_STORAGE_KEY,
  isGlassToGlassTracingOn,
  TURN_TRACE_MAX_BYTES,
  TURN_TRACE_TOPIC,
  TurnClientTimingTracker,
  watchTurnClientTiming,
  type TurnTimingRoom,
} from '../client-timing.js';

type AnyHandler = (...args: unknown[]) => void;

function createFakeTurnRoom() {
  const handlers = new Map<string, Set<AnyHandler>>();
  const publishData = vi.fn(
    (_data: Uint8Array, _opts: { reliable: boolean; topic: string }): Promise<void> =>
      Promise.resolve()
  );
  const on = vi.fn((event: string, cb: AnyHandler) => {
    if (!handlers.has(event)) handlers.set(event, new Set());
    handlers.get(event)?.add(cb);
  });
  const off = vi.fn((event: string, cb: AnyHandler) => {
    handlers.get(event)?.delete(cb);
  });
  const room: TurnTimingRoom & {
    emit: (event: string, ...args: unknown[]) => void;
    listenerCount: () => number;
  } = {
    localParticipant: { identity: 'user-1', publishData },
    on,
    off,
    emit(event: string, ...args: unknown[]) {
      for (const cb of [...(handlers.get(event) ?? [])]) cb(...args);
    },
    listenerCount() {
      let total = 0;
      for (const set of handlers.values()) total += set.size;
      return total;
    },
  };
  return { room, publishData, on };
}

describe('web per-turn glass-to-glass client timing', () => {
  afterEach(() => {
    localStorage.removeItem(GLASS_TO_GLASS_STORAGE_KEY);
    vi.restoreAllMocks();
  });

  it('defaults VITE_GLASS_TO_GLASS_TRACING to off and emits zero bytes / attaches zero listeners', () => {
    expect(isGlassToGlassTracingOn()).toBe(false);
    const { room, publishData, on } = createFakeTurnRoom();
    const stop = watchTurnClientTiming(room);

    expect(on).not.toHaveBeenCalled();
    expect(room.listenerCount()).toBe(0);
    room.emit('activeSpeakersChanged', [{ identity: 'user-1' }]);
    room.emit('activeSpeakersChanged', []);
    room.emit('participantAttributesChanged', { 'lk.agent.state': 'speaking' }, { isAgent: true });
    expect(publishData).not.toHaveBeenCalled();
    stop();
  });

  it('encodes bounded < 512B relative monotonic JSON and rejects negative/NaN offsets', () => {
    const bytes = encodeTurnTrace({
      v: 1,
      turnSeq: 2,
      traceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      platform: 'web',
      micReleaseToAudioHeardMs: 412.6,
      agentTrackToFirstFrameMs: 33.4,
      jitterBufferMs: 15.2,
      audioUnderrunCount: 1,
    });
    expect(bytes).not.toBeNull();
    expect(bytes!.byteLength).toBeLessThanOrEqual(TURN_TRACE_MAX_BYTES);
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes!));
    expect(parsed).toEqual({
      v: 1,
      turnSeq: 2,
      traceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      platform: 'web',
      micReleaseToAudioHeardMs: 413,
      agentTrackToFirstFrameMs: 33,
      jitterBufferMs: 15,
      audioUnderrunCount: 1,
    });

    expect(
      encodeTurnTrace({ v: 1, turnSeq: 1, platform: 'web', micReleaseToAudioHeardMs: -5 })
    ).toBeNull();
    expect(
      encodeTurnTrace({ v: 1, turnSeq: 1, platform: 'web', micReleaseToAudioHeardMs: Number.NaN })
    ).toBeNull();
    expect(
      encodeTurnTrace({ v: 1, turnSeq: 0, platform: 'web', micReleaseToAudioHeardMs: 100 })
    ).toBeNull();
  });

  it('is immune to +90s Date.now() device wall-clock skew because it uses performance.now()', () => {
    let monoMs = 5_000;
    let wallMs = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => wallMs);

    const tracker = new TurnClientTimingTracker(() => monoMs);
    tracker.onMicRelease('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');

    // Simulate +90s wall-clock jump mid-turn while monotonic clock advances 520ms
    wallMs += 90_000;
    monoMs += 480;
    tracker.onAgentAudioTrack();
    monoMs += 40;

    const result = tracker.onAgentAudioFirstFrame({ jitterBufferMs: 19, audioUnderrunCount: 0 });
    expect(result).not.toBeNull();
    expect(result!.payload.micReleaseToAudioHeardMs).toBe(520);
    expect(result!.payload.agentTrackToFirstFrameMs).toBe(40);
    expect(result!.payload.turnSeq).toBe(1);
    expect(result!.bytes.byteLength).toBeLessThanOrEqual(TURN_TRACE_MAX_BYTES);
  });

  it('publishes reliable ferni.turn_trace payloads per turn when enabled and strips PII', () => {
    let monoMs = 10_000;
    const { room, publishData } = createFakeTurnRoom();
    const stop = watchTurnClientTiming(room, { enabled: true, now: () => monoMs });

    expect(room.listenerCount()).toBe(3);

    // User speaks then stops -> mic release
    room.emit('activeSpeakersChanged', [{ identity: 'user-1' }]);
    monoMs += 1_000;
    room.emit('activeSpeakersChanged', []);

    // Agent track arrives then begins speaking
    monoMs += 310;
    room.emit('trackSubscribed', { kind: 'audio' }, {}, { isAgent: true });
    monoMs += 45;
    room.emit(
      'participantAttributesChanged',
      { 'lk.agent.state': 'speaking' },
      { identity: 'agent-ferni', isAgent: true }
    );

    expect(publishData).toHaveBeenCalledOnce();
    const [bytes, options] = publishData.mock.calls[0]!;
    expect(options).toEqual({ reliable: true, topic: TURN_TRACE_TOPIC });
    expect(bytes.byteLength).toBeLessThanOrEqual(TURN_TRACE_MAX_BYTES);

    const text = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(text);
    expect(parsed).toEqual({
      v: 1,
      turnSeq: 1,
      platform: 'web',
      micReleaseToAudioHeardMs: 355,
      agentTrackToFirstFrameMs: 45,
    });
    expect(text).not.toContain('user-1');
    expect(text).not.toContain('agent-ferni');

    stop();
    expect(room.listenerCount()).toBe(0);
  });
});

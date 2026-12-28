import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGatewayTTSNode, resetGatewayTTSMetrics } from '../gateway-tts-node.js';
import { createTTSCache, setTTSCache } from '../../../services/tts/tts-cache.js';
import type { ITTSProvider } from '../types.js';

const mockProvider: ITTSProvider = {
  name: 'mock-cartesia',
  synthesize: vi.fn(),
  isAvailable: vi.fn().mockResolvedValue(true),
  estimateDuration: vi.fn().mockReturnValue(100),
};

vi.mock('../providers/index.js', () => ({
  getTTSProvider: () => mockProvider,
  getCartesiaProvider: () => mockProvider,
  CartesiaTTSProvider: vi.fn(),
  createCartesiaProvider: vi.fn(),
}));

vi.mock('@livekit/rtc-node', () => ({
  AudioFrame: class MockAudioFrame {
    data: Int16Array;
    sampleRate: number;
    channels: number;
    samplesPerChannel: number;

    constructor(data: Int16Array, sampleRate: number, channels: number, samplesPerChannel: number) {
      this.data = data;
      this.sampleRate = sampleRate;
      this.channels = channels;
      this.samplesPerChannel = samplesPerChannel;
    }
  },
}));

const pcm = (bytes = 4800): ArrayBuffer => new ArrayBuffer(bytes);

async function drain(stream: ReadableStream<unknown> | null): Promise<unknown[]> {
  if (!stream) return [];
  const frames: unknown[] = [];
  const reader = stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) frames.push(value);
  }
  return frames;
}

describe('GatewayTTSNode cancellation, prefetch & timer hygiene (VT-07)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetGatewayTTSMetrics();
    delete mockProvider.synthesizeStreaming;
    delete mockProvider.openReplyStream;
    mockProvider.synthesize = vi.fn().mockResolvedValue(pcm());
    setTTSCache(createTTSCache({ maxEntries: 100 }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('stops synthesizing subsequent sentences and cancels upstream textStream on barge-in cancel', async () => {
    let textCtl!: ReadableStreamDefaultController<string>;
    let upstreamCancelled = false;

    const textStream = new ReadableStream<string>({
      start(controller) {
        textCtl = controller;
      },
      cancel() {
        upstreamCancelled = true;
      },
    });

    const node = createGatewayTTSNode({
      voiceId: 'test-voice',
      sessionId: 'barge-in-rest',
      enableCache: false,
      enableStreamingOverlap: true,
    });

    const audioStream = await node(textStream);
    expect(audioStream).not.toBeNull();
    const audioReader = audioStream!.getReader();

    // Emit sentence 1 -> triggers synthesis 1
    textCtl.enqueue('This is the first complete sentence here. ');
    const first = await audioReader.read();
    expect(first.done).toBe(false);
    expect(mockProvider.synthesize).toHaveBeenCalledTimes(1);

    // Consumer barges in and cancels audio stream before sentence 2 arrives
    await audioReader.cancel();
    expect(upstreamCancelled).toBe(true);

    // Ensure no second synthesis ever occurs
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });
    expect(mockProvider.synthesize).toHaveBeenCalledTimes(1);
  });

  it('aborts in-flight synthesis immediately on cancel and leaves zero active timers', async () => {
    vi.useFakeTimers();

    let textCtl!: ReadableStreamDefaultController<string>;
    let callCount = 0;
    mockProvider.synthesize = vi.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) return Promise.resolve(pcm(960)); // 1 frame (20ms)
      // Second sentence hangs forever if not aborted
      return new Promise<ArrayBuffer>(() => {
        /* never resolves */
      });
    });

    const textStream = new ReadableStream<string>({
      start(controller) {
        textCtl = controller;
      },
    });

    const node = createGatewayTTSNode({
      voiceId: 'test-voice',
      sessionId: 'barge-in-inflight',
      enableCache: false,
      enableStreamingOverlap: true,
      timeoutMs: 30_000,
    });

    const audioStream = await node(textStream);
    const audioReader = audioStream!.getReader();

    textCtl.enqueue('First complete sentence right here. ');
    const first = await audioReader.read();
    expect(first.done).toBe(false);

    // Start sentence 2 which hangs in provider.synthesize() with a 30s timeout timer
    textCtl.enqueue('Second sentence that hangs in flight. ');
    await vi.advanceTimersByTimeAsync(0);
    expect(mockProvider.synthesize).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    // Cancel immediately: AbortController aborts the race and clears the 30s timer
    await audioReader.cancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('skips REST prefetch when WebSocket chunk streaming is active', async () => {
    const streamedTexts: string[] = [];
    mockProvider.synthesizeStreaming = vi.fn().mockImplementation(async function* (text: string) {
      streamedTexts.push(text);
      yield pcm(960);
    });

    const textStream = new ReadableStream<string>({
      start(controller) {
        // Two full sentences buffered together would trigger REST prefetch if unguarded
        controller.enqueue(
          'First full sentence delivered now. Second full sentence already buffered here. '
        );
        controller.close();
      },
    });

    const node = createGatewayTTSNode({
      voiceId: 'test-voice',
      sessionId: 'ws-no-rest-prefetch',
      enableCache: false,
      enableStreamingOverlap: true,
    });

    const frames = await drain(await node(textStream));
    expect(frames.length).toBeGreaterThanOrEqual(2);
    expect(streamedTexts).toHaveLength(2);
    expect(mockProvider.synthesize).not.toHaveBeenCalled();
  });

  it('cancels active WebSocket synthesizeStreaming iterator immediately on barge-in', async () => {
    let iteratorReturned = false;
    let releaseSecondChunk: () => void = () => undefined;

    mockProvider.synthesizeStreaming = vi.fn().mockImplementation(async function* () {
      try {
        yield pcm(960);
        await new Promise<void>((resolve) => {
          releaseSecondChunk = resolve;
        });
        yield pcm(960);
      } finally {
        iteratorReturned = true;
      }
    });

    let textCtl!: ReadableStreamDefaultController<string>;
    const textStream = new ReadableStream<string>({
      start(controller) {
        textCtl = controller;
      },
    });

    const node = createGatewayTTSNode({
      voiceId: 'test-voice',
      sessionId: 'ws-barge-in',
      enableCache: false,
      enableStreamingOverlap: true,
    });

    const audioStream = await node(textStream);
    const reader = audioStream!.getReader();

    textCtl.enqueue('First streamed sentence on websocket. ');
    const first = await reader.read();
    expect(first.done).toBe(false);

    // Cancel while iterator is awaiting next chunk
    await reader.cancel();
    // Unblock the mocked generator's internal await so its finally block can observe return()
    releaseSecondChunk();
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });

    expect(iteratorReturned).toBe(true);
    expect(mockProvider.synthesizeStreaming).toHaveBeenCalledTimes(1);
    expect(mockProvider.synthesize).not.toHaveBeenCalled();
  });

  it('does not emit unhandledRejection when a speculative prefetch fails after cancel or skip', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      let rejectPrefetch!: (err: Error) => void;
      let call = 0;
      mockProvider.synthesize = vi.fn().mockImplementation(() => {
        call++;
        if (call === 1) return Promise.resolve(pcm(960));
        return new Promise<ArrayBuffer>((_resolve, reject) => {
          rejectPrefetch = reject;
        });
      });

      let textCtl!: ReadableStreamDefaultController<string>;
      const textStream = new ReadableStream<string>({
        start(controller) {
          textCtl = controller;
        },
      });

      const node = createGatewayTTSNode({
        voiceId: 'test-voice',
        sessionId: 'prefetch-reject',
        enableCache: false,
        enableStreamingOverlap: true,
      });

      const audioStream = await node(textStream);
      const reader = audioStream!.getReader();

      // Enqueue 2 full sentences together so sentence 2 is prefetched right after sentence 1
      textCtl.enqueue(
        'First complete sentence right here. Second complete sentence prefetched now. '
      );
      const first = await reader.read();
      expect(first.done).toBe(false);
      expect(mockProvider.synthesize).toHaveBeenCalledTimes(2);

      // Cancel stream and reject the speculative prefetch promise
      await reader.cancel();
      rejectPrefetch(new Error('prefetch network error'));

      // Give Node a full macrotask turn to surface any unhandled rejection
      await new Promise<void>((r) => {
        setTimeout(r, 20);
      });
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('clears timeout timers on non-streaming cache miss, speculative cache hit, and frame-stream cancel', async () => {
    vi.useFakeTimers();

    // 1. Non-streaming cache miss leaves 0 timers after completion
    mockProvider.synthesize = vi.fn().mockResolvedValue(pcm(960));
    const node = createGatewayTTSNode({
      voiceId: 'test-voice',
      sessionId: 'timer-cleanup-miss',
      enableCache: true,
      enableStreamingOverlap: false,
      timeoutMs: 30_000,
    });

    const missStream = await node(
      new ReadableStream<string>({
        start(c) {
          c.enqueue('Cached phrase for timer test.');
          c.close();
        },
      })
    );
    await drain(missStream);
    expect(vi.getTimerCount()).toBe(0);

    // 2. Speculative synthesis on cache hit aborts and clears its 30s timer immediately
    mockProvider.synthesize = vi.fn().mockImplementation(
      () =>
        new Promise<ArrayBuffer>(() => {
          /* never resolves */
        })
    );
    const specNode = createGatewayTTSNode({
      voiceId: 'test-voice',
      sessionId: 'timer-cleanup-spec',
      enableCache: true,
      enableSpeculativeSynthesis: true,
      enableStreamingOverlap: false,
      timeoutMs: 30_000,
    });

    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const hitStream = await specNode(
      new ReadableStream<string>({
        start(c) {
          c.enqueue('Cached phrase for timer test.');
          c.close();
        },
      })
    );
    // Advance 1ms to let LRUCache's internal 1ms TTL clock tick settle; any leaked 30s timer would remain
    await vi.advanceTimersByTimeAsync(1);
    expect(setTimeoutSpy.mock.calls.some((call) => call[1] === 30_000)).toBe(true);
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    setTimeoutSpy.mockRestore();
    clearTimeoutSpy.mockRestore();
    await drain(hitStream);
    expect(vi.getTimerCount()).toBe(0);

    // 3. Cancelling a multi-frame createAudioFrameStream clears its frame-pacing timer
    mockProvider.synthesize = vi.fn().mockResolvedValue(pcm(4800)); // 5 frames of 20ms
    const multiFrameStream = await node(
      new ReadableStream<string>({
        start(c) {
          c.enqueue('Another uncached phrase with multiple frames.');
          c.close();
        },
      })
    );
    const reader = multiFrameStream!.getReader();
    const firstFrame = await reader.read();
    expect(firstFrame.done).toBe(false);
    // pull() queued a pacing timer for frame 2; cancelling must clear it immediately
    await reader.cancel();
    expect(vi.getTimerCount()).toBe(0);
  });
});

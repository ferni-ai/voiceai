import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CartesiaTTSProvider } from '../providers/cartesia.js';
import type { ContextHandler } from '../providers/cartesia-socket.js';

const STREAM_TIMEOUT_MS = 30_000;

interface RecordedSend {
  contextId: string;
  request: Record<string, unknown>;
  handler: ContextHandler;
}

class ControlledFakeSocket {
  sends: RecordedSend[] = [];
  cancelled: string[] = [];
  released: string[] = [];

  async send(contextId: string, request: object, handler: ContextHandler): Promise<void> {
    this.sends.push({ contextId, request: request as Record<string, unknown>, handler });
  }

  cancel(contextId: string): void {
    this.cancelled.push(contextId);
  }

  release(contextId: string): void {
    this.released.push(contextId);
  }
}

function createHarness(): { provider: CartesiaTTSProvider; socket: ControlledFakeSocket } {
  const provider = new CartesiaTTSProvider();
  const socket = new ControlledFakeSocket();
  (provider as unknown as { socket: ControlledFakeSocket }).socket = socket;
  return { provider, socket };
}

async function collectAll(iterable: AsyncIterable<ArrayBuffer>): Promise<number[]> {
  const sizes: number[] = [];
  for await (const chunk of iterable) {
    sizes.push(chunk.byteLength);
  }
  return sizes;
}

describe('CartesiaTTSProvider.synthesizeStreaming timeout & lifecycle (VT-04)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('CARTESIA_API_KEY', 'test-key');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('rejects and cancels the context when a WebSocket context stalls with no frames', async () => {
    const { provider, socket } = createHarness();
    const run = collectAll(provider.synthesizeStreaming('Hello there.', 'voice-1'));
    // Prevent unhandled rejection warning before assertion attaches
    const caught = run.catch((err: unknown) => err);

    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sends).toHaveLength(1);
    const { contextId } = socket.sends[0];

    await vi.advanceTimersByTimeAsync(STREAM_TIMEOUT_MS);

    const err = await caught;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain(`timed out after ${STREAM_TIMEOUT_MS}ms`);
    expect(socket.cancelled).toEqual([contextId]);
    expect(socket.released).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects after inactivity following an initial chunk and cleans up timer + context', async () => {
    const { provider, socket } = createHarness();
    const received: number[] = [];
    const run = (async () => {
      for await (const chunk of provider.synthesizeStreaming('Partial stream.', 'voice-1')) {
        received.push(chunk.byteLength);
      }
    })();
    const caught = run.catch((err: unknown) => err);

    await vi.advanceTimersByTimeAsync(5_000);
    const { contextId, handler } = socket.sends[0];
    handler.onChunk(new ArrayBuffer(64));

    // Advance less than the inactivity deadline: still healthy, no spurious timeout.
    await vi.advanceTimersByTimeAsync(STREAM_TIMEOUT_MS - 1_000);
    expect(received).toEqual([64]);
    expect(socket.cancelled).toEqual([]);

    // Advance the remaining 1s of inactivity -> hits stall deadline.
    await vi.advanceTimersByTimeAsync(1_000);

    const err = await caught;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain(`timed out after ${STREAM_TIMEOUT_MS}ms`);
    expect(socket.cancelled).toEqual([contextId]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('completes normal long streaming without spurious timeouts and clears timers', async () => {
    const { provider, socket } = createHarness();
    const run = collectAll(provider.synthesizeStreaming('Long healthy reply.', 'voice-1'));

    await vi.advanceTimersByTimeAsync(0);
    const { contextId, handler } = socket.sends[0];

    // 4 chunks spaced 10s apart (40s total > 30s single-stall limit)
    for (const size of [16, 32, 48, 64]) {
      await vi.advanceTimersByTimeAsync(10_000);
      handler.onChunk(new ArrayBuffer(size));
    }
    await vi.advanceTimersByTimeAsync(1_000);
    handler.onDone();

    expect(await run).toEqual([16, 32, 48, 64]);
    expect(socket.released).toEqual([contextId]);
    expect(socket.cancelled).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('wakes up cleanly on AbortSignal, cancels context, and leaves zero timers', async () => {
    const { provider, socket } = createHarness();
    const abortController = new AbortController();
    const run = collectAll(
      provider.synthesizeStreaming(
        'Interrupted reply.',
        'voice-1',
        undefined,
        'en',
        abortController.signal
      )
    );

    await vi.advanceTimersByTimeAsync(0);
    const { contextId } = socket.sends[0];

    abortController.abort();
    expect(await run).toEqual([]);
    expect(socket.cancelled).toEqual([contextId]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns immediately without sending when AbortSignal is already aborted', async () => {
    const { provider, socket } = createHarness();
    const abortController = new AbortController();
    abortController.abort();

    const chunks = await collectAll(
      provider.synthesizeStreaming(
        'Never sent.',
        'voice-1',
        undefined,
        'en',
        abortController.signal
      )
    );

    expect(chunks).toEqual([]);
    expect(socket.sends).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('wakes up cleanly on socket close/error and clears the wait timer', async () => {
    const { provider, socket } = createHarness();
    const run = collectAll(provider.synthesizeStreaming('Socket drop.', 'voice-1'));
    const caught = run.catch((err: unknown) => err);

    await vi.advanceTimersByTimeAsync(0);
    const { contextId, handler } = socket.sends[0];
    handler.onError(new Error('Cartesia WebSocket closed'));

    const err = await caught;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe('Cartesia WebSocket closed');
    expect(socket.released).toEqual([contextId]);
    expect(socket.cancelled).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels the context and clears timers when consumer breaks out early', async () => {
    const { provider, socket } = createHarness();
    const iterable = provider.synthesizeStreaming('Barge in.', 'voice-1');

    const iter = iterable[Symbol.asyncIterator]();
    const firstNext = iter.next();

    await vi.advanceTimersByTimeAsync(0);
    const { contextId, handler } = socket.sends[0];
    handler.onChunk(new ArrayBuffer(128));

    const first = await firstNext;
    expect(first.done).toBe(false);
    expect(first.value?.byteLength).toBe(128);

    await iter.return?.();
    expect(socket.cancelled).toEqual([contextId]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

/**
 * Regression tests for P0/P1 voice pipeline fixes:
 * - TASTE2_BOUNDARY_TRUNCATION requests Cartesia word timestamps
 * - CartesiaSocket cancel() during coldConnect() prevents orphaned sends
 * - StreamingTTSTransform clears pending flush timer cleanly on cancel()
 * - Worker-level Silero VAD cache deduplicates loads by minSilenceDuration
 */
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CartesiaReplyStream } from '../providers/cartesia-reply-stream.js';
import { CartesiaSocket, type SocketLike } from '../providers/cartesia-socket.js';
import { CartesiaTTSProvider } from '../providers/cartesia.js';
import { createStreamingTTSTransform } from '../../../agents/shared/performance/streaming-tts-transform.js';
import { getOrLoadCachedVAD } from '../../../agents/shared/vad-cache.js';

class DeferredSocket extends EventEmitter implements SocketLike {
  readyState = 0; // CONNECTING
  sent: string[] = [];
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
  openNow(): void {
    this.readyState = 1;
    this.emit('open');
  }
}

describe('CartesiaSocket cancellation race', () => {
  it('does not send orphaned continue chunk when cancel() fires during coldConnect()', async () => {
    const fake = new DeferredSocket();
    const sock = new CartesiaSocket(
      () => 'wss://example.invalid',
      5000,
      () => fake
    );

    const sendPromise = sock.send(
      'ctx-race',
      { context_id: 'ctx-race', transcript: 'hello', continue: true },
      { onChunk: vi.fn(), onDone: vi.fn(), onError: vi.fn() }
    );

    sock.cancel('ctx-race');
    fake.openNow();
    await sendPromise;

    expect(fake.sent).toEqual([]);
    sock.close();
  });

  it('does not send orphaned chunk when CartesiaReplyStream cancels and releases during coldConnect()', async () => {
    const fake = new DeferredSocket();
    const dial = vi.fn(() => fake);
    const sock = new CartesiaSocket(() => 'wss://example.invalid', 5000, dial);
    const stream = new CartesiaReplyStream(sock, (transcript, more, contextId) => ({
      context_id: contextId,
      transcript,
      continue: more,
    }));

    const chunks: ArrayBuffer[] = [];
    const consumer = (async () => {
      for await (const pcm of stream) chunks.push(pcm);
    })();

    // Flush the enqueueSend microtask so coldConnect() is genuinely in flight before cancel().
    stream.push('hello there');
    await Promise.resolve();
    expect(dial).toHaveBeenCalledTimes(1);

    // Barge-in cancels and exits iterator finally -> release() while socket is still CONNECTING.
    stream.cancel();
    await consumer;

    // Socket finishes connecting after release() ran; tombstone must still prevent orphaned send.
    fake.openNow();
    await Promise.resolve();
    await Promise.resolve();

    expect(chunks).toEqual([]);
    expect(fake.sent).toEqual([]);
    sock.close();
  });
});

describe('TASTE2_BOUNDARY_TRUNCATION timestamp wiring', () => {
  const prevTaste2 = process.env.TASTE2_BOUNDARY_TRUNCATION;
  const prevAligned = process.env.TTS_ALIGNED_TRANSCRIPT;

  afterEach(() => {
    if (prevTaste2 === undefined) delete process.env.TASTE2_BOUNDARY_TRUNCATION;
    else process.env.TASTE2_BOUNDARY_TRUNCATION = prevTaste2;
    if (prevAligned === undefined) delete process.env.TTS_ALIGNED_TRANSCRIPT;
    else process.env.TTS_ALIGNED_TRANSCRIPT = prevAligned;
  });

  it('requests add_timestamps when TASTE2_BOUNDARY_TRUNCATION=on even if TTS_ALIGNED_TRANSCRIPT=off', async () => {
    process.env.TASTE2_BOUNDARY_TRUNCATION = 'on';
    process.env.TTS_ALIGNED_TRANSCRIPT = 'off';

    const provider = new CartesiaTTSProvider();
    const sentPayloads: Array<Record<string, unknown>> = [];
    const mockSocket = {
      send: vi.fn(async (_ctx: string, req: Record<string, unknown>) => {
        sentPayloads.push(req);
      }),
      cancel: vi.fn(),
      release: vi.fn(),
      connect: vi.fn(),
      close: vi.fn(),
    };
    Reflect.set(provider, 'socket', mockSocket);

    const stream = provider.openReplyStream('voice-1');
    stream.push('Hello there.');
    await Promise.resolve();
    stream.cancel();

    expect(sentPayloads[0]?.add_timestamps).toBe(true);
    provider.close();
  });
});

describe('StreamingTTSTransform cancel cleanup', () => {
  it('cancels pending flush timer cleanly without throwing', async () => {
    const transform = createStreamingTTSTransform({ firstChunkDelayMs: 30, firstChunkMinSize: 20 });
    const writer = transform.writable.getWriter();
    const reader = transform.readable.getReader();

    const writePromise = writer.write('Hi').catch(() => undefined);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 5);
    });
    await reader.cancel('barge-in');
    await writePromise;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 60);
    });
    const next = await reader.read();
    expect(next.done).toBe(true);
  });
});

describe('Worker-level Silero VAD cache', () => {
  it('reuses cached VAD per minSilenceDuration without reloading ONNX', async () => {
    const load = vi.fn(async (opts?: { minSilenceDuration?: number }) => ({
      id: `vad-${opts?.minSilenceDuration}`,
    }));
    const silero = { VAD: { load } } as unknown as Parameters<typeof getOrLoadCachedVAD>[0];

    const a = await getOrLoadCachedVAD(silero, 357);
    const b = await getOrLoadCachedVAD(silero, 357);
    expect(a).toBe(b);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

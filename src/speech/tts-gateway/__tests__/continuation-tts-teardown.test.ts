import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioFrame } from '@livekit/rtc-node';
import { createContinuationTTS } from '../continuation-tts.js';
import type { ReplyStream } from '../providers/cartesia-reply-stream.js';
import { prosodyTags } from '../providers/cartesia.js';
import { getSSMLProcessor } from '../ssml/processor.js';

class ScriptedReply implements ReplyStream {
  pushes: string[] = [];
  ended = false;
  cancelled = false;
  private waiter: (() => void) | null = null;
  private failWith: Error | null = null;
  private readonly chunks: ArrayBuffer[] = [];

  constructor(private readonly holdOpen = true) {}

  push(text: string): void {
    this.pushes.push(text);
  }

  end(): void {
    this.ended = true;
    this.wake();
  }

  cancel(): void {
    this.cancelled = true;
    this.wake();
  }

  emitAudio(bytes: number): void {
    this.chunks.push(new ArrayBuffer(bytes));
    this.wake();
  }

  fail(error: Error): void {
    this.failWith = error;
    this.wake();
  }

  private wake(): void {
    const w = this.waiter;
    this.waiter = null;
    w?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<ArrayBuffer> {
    while (true) {
      if (this.chunks.length > 0) {
        yield this.chunks.shift()!;
        continue;
      }
      if (this.failWith) {
        const err = this.failWith;
        this.failWith = null;
        throw err;
      }
      if (this.cancelled || (!this.holdOpen && this.ended)) {
        return;
      }
      await new Promise<void>((resolve) => {
        this.waiter = resolve;
      });
    }
  }
}

const processor = getSSMLProcessor();

function sanitize(chunk: string) {
  const r = processor.parse(chunk);
  return { text: r.cleanText.trim(), prosody: r.prosody };
}

async function drain(stream: ReadableStream<AudioFrame>): Promise<AudioFrame[]> {
  const frames: AudioFrame[] = [];
  const reader = stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) frames.push(value);
  }
  return frames;
}

describe('createContinuationTTS teardown & context leak prevention (VT-08)', () => {
  beforeEach(() => {
    vi.stubEnv('CASCADE_SENTENCE_BREAK_MS', '0');
    vi.stubEnv('NAME_FALLING_INTONATION', 'off');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('cancels reader and open replies before awaiting feeding when reply[0] throws on an open textStream', async () => {
    let textCtl!: ReadableStreamDefaultController<string>;
    let textStreamCancelled = false;
    const textStream = new ReadableStream<string>({
      start(c) {
        textCtl = c;
      },
      cancel() {
        textStreamCancelled = true;
      },
    });

    const firstReply = new ScriptedReply(true);
    const openedReplies: ScriptedReply[] = [];
    const errors: Array<{ error: unknown; phase: string }> = [];

    const audioStream = createContinuationTTS({
      textStream,
      reply: firstReply,
      openReply: () => {
        const next = new ScriptedReply(true);
        openedReplies.push(next);
        return next;
      },
      sanitize,
      openingTags: prosodyTags,
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: (error, phase) => errors.push({ error, phase }),
      trimLeadSilence: false,
    });

    const draining = drain(audioStream);

    // Enqueue sentence 1, leave textStream open (never closed!)
    textCtl.enqueue('<emotion value="curious"/>Tell me what happened today. ');
    firstReply.emitAudio(16);
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });

    // Audio consumer fails mid-stream while textStream is still open
    firstReply.fail(new Error('cartesia context crashed'));

    // Must settle promptly without waiting for textStream to close
    const frames = await draining;
    expect(frames).toHaveLength(1);
    expect(textStreamCancelled).toBe(true);
    expect(firstReply.cancelled).toBe(true);
    expect(openedReplies).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0].phase).toBe('audio');
  });

  it('cancels all open emotion-shifted ReplyStream contexts when replies[0] fails mid-stream', async () => {
    let textCtl!: ReadableStreamDefaultController<string>;
    let textStreamCancelled = false;
    const textStream = new ReadableStream<string>({
      start(c) {
        textCtl = c;
      },
      cancel() {
        textStreamCancelled = true;
      },
    });

    const firstReply = new ScriptedReply(true);
    const openedReplies: ScriptedReply[] = [];

    const audioStream = createContinuationTTS({
      textStream,
      reply: firstReply,
      openReply: () => {
        const next = new ScriptedReply(true);
        openedReplies.push(next);
        return next;
      },
      sanitize,
      openingTags: prosodyTags,
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      trimLeadSilence: false,
    });

    const draining = drain(audioStream);

    // Push sentence 1 + emotion-shifted sentence 2 so feed() opens replies[1] while replies[0] is still active
    textCtl.enqueue('<emotion value="curious"/>You really made it? ');
    textCtl.enqueue('<emotion value="sympathetic"/>That must have been exhausting though. ');
    await new Promise<void>((r) => {
      setTimeout(r, 15);
    });

    expect(openedReplies).toHaveLength(1);

    // Now replies[0] throws while textStream is STILL open
    firstReply.fail(new Error('stream error on context 0'));

    await draining;

    expect(textStreamCancelled).toBe(true);
    expect(firstReply.cancelled).toBe(true);
    expect(openedReplies[0].cancelled).toBe(true);
  });

  it('cancels reader and every open reply on abrupt barge-in cancel', async () => {
    let textCtl!: ReadableStreamDefaultController<string>;
    let textStreamCancelled = false;
    const textStream = new ReadableStream<string>({
      start(c) {
        textCtl = c;
      },
      cancel() {
        textStreamCancelled = true;
      },
    });

    const firstReply = new ScriptedReply(true);
    const openedReplies: ScriptedReply[] = [];

    const audioStream = createContinuationTTS({
      textStream,
      reply: firstReply,
      openReply: () => {
        const next = new ScriptedReply(true);
        openedReplies.push(next);
        return next;
      },
      sanitize,
      openingTags: prosodyTags,
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      trimLeadSilence: false,
    });

    const reader = audioStream.getReader();

    textCtl.enqueue('<emotion value="curious"/>First sentence here. ');
    textCtl.enqueue('<emotion value="sympathetic"/>Second sentence shifts emotion. ');
    firstReply.emitAudio(32);

    const first = await reader.read();
    expect(first.done).toBe(false);
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });
    expect(openedReplies).toHaveLength(1);

    await reader.cancel();

    expect(textStreamCancelled).toBe(true);
    expect(firstReply.cancelled).toBe(true);
    expect(openedReplies[0].cancelled).toBe(true);
  });

  it('clears the first-chunk wait timer when cancelled or errored mid-wait', async () => {
    vi.useFakeTimers();

    // Case 1: consumer cancels while feed() is awaiting firstChunkWaitMs timer
    let textCtl1!: ReadableStreamDefaultController<string>;
    let cancelled1 = false;
    const reply1 = new ScriptedReply(true);
    const stream1 = createContinuationTTS({
      textStream: new ReadableStream<string>({
        start(c) {
          textCtl1 = c;
        },
        cancel() {
          cancelled1 = true;
        },
      }),
      reply: reply1,
      sanitize,
      openingTags: prosodyTags,
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      firstChunkWaitMs: 150,
      trimLeadSilence: false,
    });

    const reader1 = stream1.getReader();
    textCtl1.enqueue('Partial words without break');
    await vi.advanceTimersByTimeAsync(10);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await reader1.cancel();
    await vi.advanceTimersByTimeAsync(0);
    expect(cancelled1).toBe(true);
    expect(reply1.cancelled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    // Case 2: upstream textStream errors while firstChunkWaitMs timer is pending
    let textCtl2!: ReadableStreamDefaultController<string>;
    const reply2 = new ScriptedReply(true);
    const errors2: Array<{ error: unknown; phase: string }> = [];
    const stream2 = createContinuationTTS({
      textStream: new ReadableStream<string>({
        start(c) {
          textCtl2 = c;
        },
      }),
      reply: reply2,
      sanitize,
      openingTags: prosodyTags,
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: (error, phase) => errors2.push({ error, phase }),
      firstChunkWaitMs: 150,
      trimLeadSilence: false,
    });

    const draining2 = drain(stream2);
    textCtl2.enqueue('Partial words before error');
    await vi.advanceTimersByTimeAsync(10);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    textCtl2.error(new Error('LLM stream aborted'));
    await vi.advanceTimersByTimeAsync(0);
    await draining2;

    expect(reply2.cancelled).toBe(true);
    expect(errors2).toHaveLength(1);
    expect(errors2[0].phase).toBe('text');
    expect(vi.getTimerCount()).toBe(0);
  });
});

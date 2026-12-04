/**
 * A streaming TTS attempt that fails before any audio gets its text back on the retry
 * (@livekit/agents 1.11.1, agents-js #2578). Before 1.11 the retry read a fresh, empty
 * input: the words already sent were lost, and the caller heard dead air or half a reply.
 *
 * The Cartesia plugin's SynthesizeStream reads `this.input` on every attempt, so it uses
 * the SDK's default 'replay' mode, with the default three retries. These rows pin the
 * SDK behaviour that path relies on, through a stream that fails the way a dropped
 * socket does.
 */
import {
  APIConnectionError,
  DEFAULT_API_CONNECT_OPTIONS,
  initializeLogger,
  tts,
} from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { beforeAll, describe, expect, it } from 'vitest';

const SAMPLE_RATE = 24_000;
const SAMPLES = 480; // 20 ms

/** One attempt's view of the input: the text it read, and whether input ended. */
interface Attempt {
  text: string;
  ended: boolean;
}

class FlakyTTS extends tts.TTS {
  label = 'flaky-tts';
  readonly attempts: Attempt[] = [];
  /** Fail attempt 1 after reading this many text items; audio first when `audioFirst`. */
  constructor(
    readonly failAfterItems: number,
    readonly audioFirst = false
  ) {
    super(SAMPLE_RATE, 1, { streaming: true });
    this.on('error', () => undefined); // a failed attempt emits; the rows read the attempts
  }
  synthesize(): tts.ChunkedStream {
    throw new Error('streaming only');
  }
  stream(): tts.SynthesizeStream {
    return new FlakyStream(this, {
      ...DEFAULT_API_CONNECT_OPTIONS,
      maxRetry: 2,
      retryIntervalMs: 0,
    });
  }
}

class FlakyStream extends tts.SynthesizeStream {
  label = 'flaky-tts';
  constructor(
    private readonly model: FlakyTTS,
    conn: ConstructorParameters<typeof tts.SynthesizeStream>[1]
  ) {
    super(model, conn);
  }
  protected async run(): Promise<void> {
    const attempt: Attempt = { text: '', ended: false };
    this.model.attempts.push(attempt);
    const first = this.model.attempts.length === 1;
    let items = 0;
    if (first && this.model.audioFirst) this.pushFrame();
    for await (const item of this.input) {
      if (typeof item === 'string') {
        attempt.text += item;
        items += 1;
      }
      if (first && items >= this.model.failAfterItems) {
        throw new APIConnectionError({ message: 'socket dropped', options: { retryable: true } });
      }
    }
    attempt.ended = true;
    this.pushFrame();
  }
  private pushFrame(): void {
    const frame = new AudioFrame(new Int16Array(SAMPLES), SAMPLE_RATE, 1, SAMPLES);
    this.queue.put({ requestId: 'r', segmentId: 's', frame, final: false });
  }
}

/** Push the reply in pieces, end the input, and read the stream to its end. */
async function speak(model: FlakyTTS, pieces: string[]): Promise<number> {
  const stream = model.stream();
  for (const p of pieces) stream.pushText(p);
  stream.endInput();
  let frames = 0;
  for await (const ev of stream) {
    if (ev !== tts.SynthesizeStream.END_OF_STREAM) frames += 1;
  }
  return frames;
}

const PIECES = ['Sure, ', 'I can move ', 'the dentist ', 'to Thursday.'];

describe('streaming TTS: an attempt that fails before audio replays its text', () => {
  beforeAll(() => initializeLogger({ pretty: false, level: 'silent' }));

  it('the retry reads every piece sent before the failure, then the rest', async () => {
    const model = new FlakyTTS(2);
    const frames = await speak(model, PIECES);
    expect(model.attempts).toHaveLength(2);
    expect(model.attempts[0]).toEqual({ text: 'Sure, I can move ', ended: false });
    expect(model.attempts[1]).toEqual({ text: PIECES.join(''), ended: true });
    expect(frames).toBe(1);
  });

  it('an attempt that already sent audio is not retried, so nothing is spoken twice', async () => {
    const model = new FlakyTTS(2, true);
    const frames = await speak(model, PIECES);
    expect(model.attempts).toHaveLength(1);
    expect(frames).toBe(1); // the one frame that went out before the failure
  });
});

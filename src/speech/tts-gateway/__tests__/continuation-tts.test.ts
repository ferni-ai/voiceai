import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioFrame } from '@livekit/rtc-node';
import { createContinuationTTS, sentenceBreakMs } from '../continuation-tts.js';
import {
  createMidThoughtPivotTracker,
  type AhaMicroLiftCue,
  type MidThoughtGateSnapshot,
  type MidThoughtInsight,
  type MidThoughtPivotOptions,
} from '../mid-thought-pivot.js';
import type { ReplyStream } from '../providers/cartesia-reply-stream.js';
import { prosodyTags } from '../providers/cartesia.js';
import { getSSMLProcessor } from '../ssml/processor.js';

/** A reply stream that records pushes and plays back scripted audio. */
class FakeReply implements ReplyStream {
  pushes: string[] = [];
  ended = false;
  cancelled = false;
  private release: (() => void) | null = null;
  constructor(
    private readonly audio: number[] = [],
    private readonly holdOpen = false
  ) {}
  push(text: string) {
    this.pushes.push(text);
  }
  end() {
    this.ended = true;
  }
  cancel() {
    this.cancelled = true;
    this.release?.();
  }
  async *[Symbol.asyncIterator]() {
    for (const n of this.audio) yield new ArrayBuffer(n);
    if (this.holdOpen) {
      await new Promise<void>((r) => {
        this.release = r;
      });
    }
  }
}

function textStream(pieces: string[]) {
  return new ReadableStream<string>({
    start(c) {
      for (const p of pieces) c.enqueue(p);
      c.close();
    },
  });
}

const processor = getSSMLProcessor();

// The tests below pin exact pushes; the sentence pause has its own tests at the end.
beforeEach(() => vi.stubEnv('CASCADE_SENTENCE_BREAK_MS', '0'));
afterEach(() => vi.unstubAllEnvs());
function run(
  pieces: string[],
  reply: FakeReply,
  emotion?: string,
  openReply?: () => FakeReply,
  baseSpeed?: number
) {
  let firstAudio = 0;
  const errors: unknown[] = [];
  const stream = createContinuationTTS({
    textStream: textStream(pieces),
    reply,
    sanitize: (chunk) => {
      const r = processor.parse(chunk);
      return { text: r.cleanText.trim(), prosody: r.prosody };
    },
    openingTags: prosodyTags,
    emotion,
    openReply,
    baseSpeed,
    toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
    onFirstAudio: () => firstAudio++,
    onError: (e) => errors.push(e),
  });
  return { stream, firstAudio: () => firstAudio, errors };
}

async function drain(stream: ReadableStream<AudioFrame>) {
  const frames: AudioFrame[] = [];
  for await (const f of stream) frames.push(f);
  return frames;
}

describe('createContinuationTTS', () => {
  it('voices the whole reply on one stream, emotion once at the start, no tag text', async () => {
    const reply = new FakeReply([8, 8]);
    const { stream, firstAudio } = run(
      [
        '<emotion value="affectionate"/><break time="200ms"/>You caught me. ',
        'Guilty as charged.<break time="80ms"/> I guess that is my default',
        " state, isn't it?",
      ],
      reply
    );
    const frames = await drain(stream as unknown as ReadableStream<AudioFrame>);

    expect(frames).toHaveLength(2);
    expect(firstAudio()).toBe(1);
    expect(reply.ended).toBe(true);
    expect(reply.pushes[0].startsWith('<emotion value="affectionate"/>')).toBe(true);
    const spoken = reply.pushes.join('');
    expect(spoken.match(/<emotion/g)).toHaveLength(1);
    expect(spoken).not.toMatch(/<break|ratio|time=/);
    expect(spoken).toContain("Guilty as charged. I guess that is my default state, isn't it?");
  });

  it('marks the first LLM text and the first push once each, text first', async () => {
    const stages: string[] = [];
    const reply = new FakeReply([4]);
    const stream = createContinuationTTS({
      textStream: textStream(['Oh', ' no, not the keyboard again. ', 'Is it still working?']),
      reply,
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: () => '',
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onStage: (stage) => stages.push(stage),
      onError: () => undefined,
    });
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    // The second piece holds the whole first sentence: it is in before that piece is pushed.
    expect(stages).toEqual(['text', 'sentence', 'push']);
  });

  describe("the first full sentence (the receipt's ttsSentenceMs)", () => {
    /** Text handed over one piece at a time, the gateway's stages as they happen. */
    function feedBy(reply = new FakeReply([4])) {
      let ctl!: ReadableStreamDefaultController<string>;
      const stages: string[] = [];
      const stream = createContinuationTTS({
        textStream: new ReadableStream<string>({ start: (c) => void (ctl = c) }),
        reply,
        sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
        openingTags: () => '',
        toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
        onFirstAudio: () => undefined,
        onStage: (stage) => stages.push(stage),
        onError: () => undefined,
      }) as unknown as ReadableStream<AudioFrame>;
      const tick = () =>
        new Promise<void>((r) => {
          setTimeout(r, 5);
        });
      const say = async (piece: string) => (ctl.enqueue(piece), tick());
      const end = async () => (ctl.close(), tick());
      const sentences = () => stages.filter((s) => s === 'sentence').length;
      return { stream, say, end, sentences, tick };
    }

    it('is marked once, when an end and a space are in: not on "3.5" or "..."', async () => {
      const f = feedBy();
      const done = drain(f.stream);
      await f.say('It was 3.5');
      await f.say(' miles... ');
      expect(f.sentences()).toBe(0);
      await f.say('all uphill. ');
      expect(f.sentences()).toBe(1);
      await f.say('Then rain. ');
      await f.end();
      await done;
      expect(f.sentences()).toBe(1);
    });

    it('is the end of a reply that ran out without one', async () => {
      const f = feedBy();
      const done = drain(f.stream);
      await f.say('Sure');
      await f.say(' thing');
      expect(f.sentences()).toBe(0);
      await f.end();
      await done;
      expect(f.sentences()).toBe(1);
    });

    it('is not marked for a reply cut before its first sentence', async () => {
      const f = feedBy(new FakeReply([8], true));
      const r = f.stream.getReader();
      await f.say('A long reply the caller talks over');
      await r.read();
      await r.cancel();
      await f.end().catch(() => undefined);
      await f.tick();
      expect(f.sentences()).toBe(0);
    });
  });

  it('sends the first words at a word boundary when no clause break comes soon', async () => {
    const reply = new FakeReply([4]);
    let pushedBeforeRest = '';
    const slow = new ReadableStream<string>({
      async start(c) {
        c.enqueue('Honestly I think that the keyb');
        await new Promise<void>((r) => {
          setTimeout(r, 120);
        });
        pushedBeforeRest = reply.pushes.join('');
        c.enqueue('oard is gone for good. ');
        c.close();
      },
    });
    const stream = createContinuationTTS({
      textStream: slow,
      reply,
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: () => '',
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      firstChunkWaitMs: 20,
    });
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(pushedBeforeRest).toBe('Honestly I think that the ');
    expect(reply.pushes.join('')).toBe('Honestly I think that the keyboard is gone for good. ');
  });

  // A short opening ("Yeah, la") under the 12-character minimum used to sit
  // until the next token arrived, after the wait had already expired.
  it('sends a short opening once the wait expires instead of holding it for the next token', async () => {
    const reply = new FakeReply([4]);
    let pushedBeforeRest = '';
    const slow = new ReadableStream<string>({
      async start(c) {
        c.enqueue('Yeah, la');
        await new Promise<void>((r) => {
          setTimeout(r, 120);
        });
        pushedBeforeRest = reply.pushes.join('');
        c.enqueue('ter tonight works. ');
        c.close();
      },
    });
    const stream = createContinuationTTS({
      textStream: slow,
      reply,
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: () => '',
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      firstChunkWaitMs: 20,
    });
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(pushedBeforeRest).toBe('Yeah, ');
    expect(reply.pushes.join('')).toBe('Yeah, later tonight works. ');
  });

  it('falls back to the session emotion when the reply names none', async () => {
    const reply = new FakeReply([4]);
    const { stream } = run(['That sounds like a really long week.'], reply, 'sympathetic');
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(reply.pushes[0]).toBe(
      '<emotion value="sympathetic"/>That sounds like a really long week. '
    );
  });

  // The session emotion is the CALLER's detected mood (turn-handler sets
  // userData.currentEmotion). Ferni answers it; he does not mirror it.
  it.each([
    [
      'a sad caller gets a sympathetic Ferni',
      'sad',
      'That sounds like a really long week.',
      'sympathetic',
    ],
    [
      'an anxious caller gets a sympathetic Ferni',
      'anxious',
      'Okay, let us take it one step at a time.',
      'sympathetic',
    ],
    ['a happy caller gets a content Ferni', 'happy', 'Tell me everything.', 'content'],
    [
      'words veto a mood they contradict',
      'happy',
      "Oh no, I'm so sorry to hear that.",
      'sympathetic',
    ],
    [
      'an unmapped mood leaves it to the words',
      'trust',
      'Congratulations, that is amazing!',
      'content',
    ],
  ])('%s', async (_name, callerMood, line, expected) => {
    const reply = new FakeReply([4]);
    const { stream } = run([line], reply, callerMood);
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(reply.pushes[0].startsWith(`<emotion value="${expected}"/>`)).toBe(true);
  });

  it('adds no emotion when neither the mood nor the words call for one', async () => {
    const reply = new FakeReply([4]);
    const { stream } = run(['I went to the store today.'], reply, 'trust');
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(reply.pushes[0]).not.toContain('<emotion');
  });

  it('keeps a reply softer and slower until the reply changes it', async () => {
    // The humanization layer's pace and volume used to survive only the first
    // sentence; now they hold, and a later tag (e.g. the end of an interrupt
    // soft start) returns the voice to normal.
    const reply = new FakeReply([4]);
    const { stream } = run(
      [
        '<volume ratio="0.8"/><speed ratio="0.92"/>Oh, I hear you. ',
        'That sounds like a lot. ',
        '<speed ratio="1"/><volume ratio="1"/>Want to talk it through?',
      ],
      reply
    );
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(reply.pushes[0]).toContain('<volume ratio="0.8"/>');
    expect(reply.pushes[1]).toBe('That sounds like a lot. ');
    expect(reply.pushes[2].startsWith('<speed ratio="1"/><volume ratio="1"/>')).toBe(true);
  });

  it('drops big emotions (unstable pitch, #180) but passes a stable change mid-reply', async () => {
    const reply = new FakeReply([4]);
    await drain(
      run(
        [
          '<emotion value="excited"/>Wait, a life coach?! That is so cool. ',
          '<emotion value="sympathetic"/>But I know the timing is hard.',
        ],
        reply
      ).stream as unknown as ReadableStream<AudioFrame>
    );
    expect(reply.pushes[0]).not.toContain('excited');
    const later = reply.pushes.find((p) => p.includes('timing'));
    expect(later).toBe('<emotion value="sympathetic"/>But I know the timing is hard. ');
    expect(reply.pushes.filter((p) => p.includes('<emotion'))).toHaveLength(1);
  });

  it('speaks at the session pace, with reply speed tags relative to it', async () => {
    const reply = new FakeReply([10]);
    const { stream } = run(
      ['That deadline is a lot to absorb this week. ', '<speed ratio="0.9"/>Take a breath first. '],
      reply,
      undefined,
      undefined,
      1.06
    );
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(reply.pushes[0]).toContain('<speed ratio="1.06"/>');
    expect(reply.pushes[1]).toContain('<speed ratio="0.95"/>');
  });

  it('continues on a fresh generation when the emotion shifts, playing audio in order', async () => {
    // Cartesia: emotion shifts inside one generation are highly experimental;
    // use a separate context per emotion.
    const first = new FakeReply([3]);
    const second = new FakeReply([5]);
    const opened: FakeReply[] = [];
    const { stream } = run(
      [
        '<emotion value="curious"/>You got the job? ',
        'Tell me everything. ',
        '<emotion value="sympathetic"/>I know the last month was hard, though.',
      ],
      first,
      undefined,
      () => {
        opened.push(second);
        return second;
      }
    );
    const frames = (await drain(
      stream as unknown as ReadableStream<AudioFrame>
    )) as unknown as Array<{
      bytes: number;
    }>;
    expect(opened).toHaveLength(1);
    expect(first.ended).toBe(true);
    expect(first.pushes.join('')).not.toContain('sympathetic');
    expect(second.pushes[0].startsWith('<emotion value="sympathetic"/>I know')).toBe(true);
    expect(second.ended).toBe(true);
    expect(frames.map((f) => f.bytes)).toEqual([3, 5]);
  });

  it('keeps one generation when the emotion does not change', async () => {
    const reply = new FakeReply([4]);
    let opened = 0;
    await drain(
      run(['<emotion value="calm"/>Okay. ', 'Take your time.'], reply, undefined, () => {
        opened++;
        return new FakeReply();
      }).stream as unknown as ReadableStream<AudioFrame>
    );
    expect(opened).toBe(0);
  });

  it('adds no reset when the reply opened at normal speed and volume', async () => {
    const reply = new FakeReply([4]);
    const { stream } = run(['First sentence here. ', 'Second sentence here.'], reply);
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(reply.pushes[1]).toBe('Second sentence here. ');
  });

  it('cancels the provider when playback is interrupted', async () => {
    const reply = new FakeReply([8], true);
    const { stream } = run(['A long reply the user talks over.'], reply);
    const r = (stream as unknown as ReadableStream<AudioFrame>).getReader();
    await r.read();
    await r.cancel();
    expect(reply.cancelled).toBe(true);
  });
});

describe('sentence pause (Ma)', () => {
  async function pushesFor(pieces: string[], breakMs: number): Promise<string[]> {
    const reply = new FakeReply([4]);
    const stream = createContinuationTTS({
      textStream: textStream(pieces),
      reply,
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: () => '',
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      sentenceBreakMs: breakMs,
    });
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    return reply.pushes;
  }

  it('pauses between sentences, never before the first or after the last', async () => {
    const pushes = await pushesFor(
      ['That makes sense to me. ', 'Tell me more about it. ', 'What happened next?'],
      300
    );
    const spoken = pushes.join('');
    expect(spoken.match(/<break time="300ms"\/>/g)).toHaveLength(2);
    expect(spoken.startsWith('<break')).toBe(false);
    expect(spoken.trimEnd().endsWith('next?')).toBe(true);
  });

  it('does not pause after a clause that ends mid-sentence', async () => {
    const pushes = await pushesFor(
      ['Oh, well, honestly, ', 'that is a great question for later. '],
      300
    );
    expect(pushes.join('')).not.toContain('<break');
  });

  it('does not pause after an ellipsis, which often runs on mid-sentence', async () => {
    const pushes = await pushesFor(
      ['The light outside my window... ', 'reminds me of the lake back home. '],
      300
    );
    expect(pushes.join('')).not.toContain('<break');
  });

  it('can be turned off', async () => {
    const pushes = await pushesFor(['First thing here. ', 'Second thing here.'], 0);
    expect(pushes.join('')).not.toContain('<break');
  });
});

describe('sentenceBreakMs', () => {
  it('defaults to 300 ms, honours 0, caps at 2 s and ignores garbage', () => {
    expect(sentenceBreakMs({})).toBe(0); // off: each break splits Cartesia's generation
    expect(sentenceBreakMs({ CASCADE_SENTENCE_BREAK_MS: '0' })).toBe(0);
    expect(sentenceBreakMs({ CASCADE_SENTENCE_BREAK_MS: '450' })).toBe(450);
    expect(sentenceBreakMs({ CASCADE_SENTENCE_BREAK_MS: '9000' })).toBe(2000);
    expect(sentenceBreakMs({ CASCADE_SENTENCE_BREAK_MS: 'soon' })).toBe(0);
  });
});

describe('first audio held by an opening sound', () => {
  function held(holdMs: number, reply: FakeReply) {
    const order: string[] = [];
    const onFirstAudio = Object.assign(() => order.push('first-audio'), {
      hold: async () => {
        order.push('hold');
        await new Promise<void>((r) => {
          setTimeout(r, holdMs);
        });
        order.push('released');
      },
    });
    const stream = createContinuationTTS({
      textStream: textStream(['That sounds like a long one. ']),
      reply,
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: prosodyTags,
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio,
      onError: () => undefined,
    });
    return { stream, order };
  }

  it('waits for the hold before the first frame and the first-audio mark', async () => {
    const started = Date.now();
    const { stream, order } = held(60, new FakeReply([10, 20]));
    const frames = await drain(stream);
    expect(frames).toHaveLength(2);
    expect(order).toEqual(['hold', 'released', 'first-audio']);
    expect(Date.now() - started).toBeGreaterThanOrEqual(55);
  });

  it('plays nothing when the listener stopped during the hold', async () => {
    const { stream, order } = held(80, new FakeReply([10, 20]));
    const reader = stream.getReader();
    const first = reader.read();
    await new Promise<void>((r) => {
      setTimeout(r, 10);
    });
    await reader.cancel();
    expect((await first).done).toBe(true);
    await new Promise<void>((r) => {
      setTimeout(r, 100);
    });
    expect(order).not.toContain('first-audio');
  });
});

describe('leading silence (CASCADE_TRIM_LEAD_SILENCE)', () => {
  /** A reply whose first chunk is 110 ms of quiet then a loud tone, as Sonic sends it. */
  class SonicLikeReply extends FakeReply {
    async *[Symbol.asyncIterator]() {
      const a = new Int16Array(24 * 154);
      for (let i = 24 * 110; i < a.length; i++) a[i] = 8000;
      yield a.buffer;
      yield new Int16Array(24 * 20).fill(8000).buffer;
    }
  }

  async function firstReplyBytes(trimLeadSilence: boolean) {
    let trimmedMs: number | undefined;
    const stream = createContinuationTTS({
      textStream: textStream(['That sounds like a long one. ']),
      reply: new SonicLikeReply(),
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: prosodyTags,
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: Object.assign(() => undefined, { trimmed: (ms: number) => (trimmedMs = ms) }),
      onError: () => undefined,
      trimLeadSilence,
    });
    const frames = (await drain(stream)) as unknown as Array<{ bytes: number }>;
    return { first: frames[0]!.bytes, trimmedMs };
  }

  it('starts the reply at its first sound, 10 ms before it', async () => {
    const off = await firstReplyBytes(false);
    const on = await firstReplyBytes(true);
    expect(off).toEqual({ first: 24 * 154 * 2, trimmedMs: undefined });
    expect(on.trimmedMs).toBe(100);
    expect(on.first).toBe(24 * (154 - 100) * 2);
  });
});

describe('opening vocative delivery (single push & bounded grace wait)', () => {
  it.each([
    'Hey Seth. How did the running go this week?',
    'Hey Seth, how did the running go this week?',
    'Good morning, Seth. How are you doing today?',
  ])('sends %s in one Cartesia push and one context', async (line) => {
    const reply = new FakeReply([4]);
    let opened = 0;
    const { stream } = run([line], reply, undefined, () => {
      opened++;
      return new FakeReply([4]);
    });
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(opened).toBe(0);
    expect(reply.pushes).toEqual([`${line} `]);
  });

  it('still flushes a single-sentence vocative reply on stream end', async () => {
    const reply = new FakeReply([4]);
    const { stream } = run(['Hey Seth.'], reply);
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(reply.pushes).toEqual(['Hey Seth. ']);
  });

  it('gives a bare opening vocative a bounded grace wait so the next clause joins it', async () => {
    const reply = new FakeReply([4]);
    const slow = new ReadableStream<string>({
      async start(c) {
        c.enqueue('Hey Seth, ');
        await new Promise<void>((r) => {
          setTimeout(r, 30);
        });
        c.enqueue('how did the run go? ');
        c.close();
      },
    });
    const stream = createContinuationTTS({
      textStream: slow,
      reply,
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: () => '',
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      firstChunkWaitMs: 20,
    });
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(reply.pushes).toEqual(['Hey Seth, how did the run go? ']);
  });

  it('still flushes a stalled bare opening vocative once its grace window expires', async () => {
    const reply = new FakeReply([4]);
    let pushedDuringStall = '';
    const slow = new ReadableStream<string>({
      async start(c) {
        c.enqueue('Hey Seth, ');
        await new Promise<void>((r) => {
          setTimeout(r, 100);
        });
        pushedDuringStall = reply.pushes.join('');
        c.enqueue('how are you? ');
        c.close();
      },
    });
    const stream = createContinuationTTS({
      textStream: slow,
      reply,
      sanitize: (chunk) => ({ text: chunk.trim(), prosody: {} }),
      openingTags: () => '',
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      firstChunkWaitMs: 20,
    });
    await drain(stream as unknown as ReadableStream<AudioFrame>);
    expect(pushedDuringStall).toBe('Hey Seth, ');
    expect(reply.pushes.join('')).toBe('Hey Seth, how are you? ');
  });
});

describe('mid-thought self-interrupts (MID_THOUGHT_PIVOTS)', () => {
  const OPEN_GATE: MidThoughtGateSnapshot = { state: 'none', sessionPlayfulness: 'subtle' };

  function runWithPivot(
    stream: ReadableStream<string>,
    reply: FakeReply,
    midThoughtPivot?: MidThoughtPivotOptions
  ) {
    return createContinuationTTS({
      textStream: stream,
      reply,
      sanitize: (chunk) => {
        const r = processor.parse(chunk);
        return { text: r.cleanText.trim(), prosody: r.prosody };
      },
      openingTags: prosodyTags,
      toFrames: (pcm) => [{ bytes: pcm.byteLength } as unknown as AudioFrame],
      onFirstAudio: () => undefined,
      onError: () => undefined,
      midThoughtPivot,
    }) as unknown as ReadableStream<AudioFrame>;
  }

  it('preserves bit-for-bit parity when MID_THOUGHT_PIVOTS is off (default)', async () => {
    const pieces = [
      'I would start by blocking Friday afternoon. ',
      'Let us sketch out the first option together.',
    ];
    const baselineReply = new FakeReply([4, 4]);
    const flagOffReply = new FakeReply([4, 4]);
    const cues: AhaMicroLiftCue[] = [];

    const baselineFrames = await drain(runWithPivot(textStream(pieces), baselineReply));
    const flagOffFrames = await drain(
      runWithPivot(textStream(pieces), flagOffReply, {
        getInsight: () => ({
          insightId: 'ego2-1',
          pivotText: 'Thursday morning is actually open.',
          confidence: 0.95,
          arrivedAt: 1_050,
        }),
        gate: OPEN_GATE,
        turnIndex: 1,
        now: () => 1_000,
        onVisualCue: (cue) => cues.push(cue),
        env: { MID_THOUGHT_PIVOTS: 'off' },
      })
    );

    expect(flagOffReply.pushes).toEqual(baselineReply.pushes);
    expect(flagOffFrames).toEqual(baselineFrames);
    expect(cues).toHaveLength(0);
  });

  it('injects 180ms cut + 1.07x pivot + aha_micro_lift between push 1 and push 2 on instant clones', async () => {
    const reply = new FakeReply([4, 4]);
    const cues: AhaMicroLiftCue[] = [];
    let currentTime = 1_000;
    let insight: MidThoughtInsight | null = null;

    const pieces = new ReadableStream<string>({
      async start(c) {
        c.enqueue('I would start by blocking Friday afternoon. ');
        await new Promise<void>((r) => {
          setTimeout(r, 15);
        });
        currentTime = 1_050;
        insight = {
          insightId: 'ego2-42',
          pivotText: 'you already booked Friday off, so Thursday morning is open.',
          confidence: 0.92,
          arrivedAt: currentTime,
        };
        c.enqueue('Let us look at the calendar together.');
        c.close();
      },
    });

    await drain(
      runWithPivot(pieces, reply, {
        getInsight: () => insight,
        gate: OPEN_GATE,
        turnIndex: 1,
        isProVoiceClone: false,
        now: () => currentTime,
        onVisualCue: (cue) => cues.push(cue),
        env: { MID_THOUGHT_PIVOTS: 'on' },
      })
    );

    expect(reply.pushes).toEqual([
      'I would start by blocking Friday afternoon. ',
      '<break time="180ms"/><speed ratio="1.07"/>Wait—actually, you already booked Friday off, so Thursday morning is open. ',
      '<speed ratio="1"/>Let us look at the calendar together. ',
    ]);
    expect(cues).toEqual([{ kind: 'aha_micro_lift', durationMs: 120, leadMs: 150 }]);
  });

  it('emits ZERO <speed> or <emotion> tags on Pro Voice Clones', async () => {
    const reply = new FakeReply([4, 4]);
    const cues: AhaMicroLiftCue[] = [];
    const pieces = [
      'I would start by blocking Friday afternoon. ',
      'Let us look at the calendar together.',
    ];

    await drain(
      runWithPivot(textStream(pieces), reply, {
        getInsight: () => ({
          insightId: 'ego2-pvc',
          pivotText: '<speed ratio="1.15"/><emotion value="happy"/>Thursday morning is wide open.',
          confidence: 0.95,
          arrivedAt: 1_020,
        }),
        gate: OPEN_GATE,
        turnIndex: 1,
        isProVoiceClone: true,
        now: () => 1_000,
        onVisualCue: (cue) => cues.push(cue),
        env: { MID_THOUGHT_PIVOTS: 'on' },
      })
    );

    expect(reply.pushes).toEqual([
      'I would start by blocking Friday afternoon. ',
      '<break time="180ms"/>Wait—actually, Thursday morning is wide open. ',
      'Let us look at the calendar together. ',
    ]);
    expect(reply.pushes.join('')).not.toMatch(/<speed|<emotion/i);
    expect(cues).toHaveLength(1);
  });

  it('suppresses pivot and aha_micro_lift when gate closes mid-utterance before push 2', async () => {
    const reply = new FakeReply([4, 4]);
    const cues: AhaMicroLiftCue[] = [];
    let gate: MidThoughtGateSnapshot = { state: 'none', sessionPlayfulness: 'unfiltered' };

    const pieces = new ReadableStream<string>({
      async start(c) {
        c.enqueue('First sentence goes out here. ');
        await new Promise<void>((r) => {
          setTimeout(r, 15);
        });
        gate = { state: 'watch', sessionPlayfulness: 'unfiltered' };
        c.enqueue('Second sentence follows cleanly.');
        c.close();
      },
    });

    await drain(
      runWithPivot(pieces, reply, {
        getInsight: () => ({
          insightId: 'ego2-veto',
          pivotText: 'actually check Thursday instead.',
          confidence: 0.99,
          arrivedAt: 1_050,
        }),
        gate: () => gate,
        turnIndex: 1,
        now: () => 1_000,
        onVisualCue: (cue) => cues.push(cue),
        env: { MID_THOUGHT_PIVOTS: 'on' },
      })
    );

    expect(reply.pushes).toEqual([
      'First sentence goes out here. ',
      'Second sentence follows cleanly. ',
    ]);
    expect(cues).toHaveLength(0);
  });

  it('defers cleanly when insight arrives before push 1 or after push 2 already flushed', async () => {
    // Early arrival (arrivedAt < push1StartedAt)
    const earlyReply = new FakeReply([4]);
    const earlyCues: AhaMicroLiftCue[] = [];
    await drain(
      runWithPivot(
        textStream(['First sentence goes out here. ', 'Second sentence follows cleanly.']),
        earlyReply,
        {
          getInsight: () => ({
            insightId: 'ego2-early',
            pivotText: 'arrived too early.',
            confidence: 0.95,
            arrivedAt: 950,
          }),
          gate: OPEN_GATE,
          turnIndex: 1,
          now: () => 1_000,
          onVisualCue: (cue) => earlyCues.push(cue),
          env: { MID_THOUGHT_PIVOTS: 'on' },
        }
      )
    );
    expect(earlyReply.pushes).toEqual([
      'First sentence goes out here. ',
      'Second sentence follows cleanly. ',
    ]);
    expect(earlyCues).toHaveLength(0);

    // Late arrival 50ms AFTER push 2 already flushed (before push 3)
    const lateReply = new FakeReply([4, 4]);
    const lateCues: AhaMicroLiftCue[] = [];
    let lateInsight: MidThoughtInsight | null = null;
    const lateStream = new ReadableStream<string>({
      async start(c) {
        c.enqueue('First sentence goes out here. ');
        c.enqueue('Second sentence already flushed. ');
        await new Promise<void>((r) => {
          setTimeout(r, 50);
        });
        lateInsight = {
          insightId: 'ego2-late',
          pivotText: 'arrived after push two.',
          confidence: 0.97,
          arrivedAt: Date.now(),
        };
        c.enqueue('Third sentence finishes untouched.');
        c.close();
      },
    });
    await drain(
      runWithPivot(lateStream, lateReply, {
        getInsight: () => lateInsight,
        gate: OPEN_GATE,
        turnIndex: 1,
        onVisualCue: (cue) => lateCues.push(cue),
        env: { MID_THOUGHT_PIVOTS: 'on' },
      })
    );
    expect(lateReply.pushes).toEqual([
      'First sentence goes out here. ',
      'Second sentence already flushed. ',
      'Third sentence finishes untouched. ',
    ]);
    expect(lateCues).toHaveLength(0);
  });

  it('enforces per-call tracker cadence across turns in continuation-tts', async () => {
    const tracker = createMidThoughtPivotTracker();
    const runTurn = async (turnIndex: number) => {
      const reply = new FakeReply([4]);
      const cues: AhaMicroLiftCue[] = [];
      await drain(
        runWithPivot(
          textStream(['First sentence goes out here. ', 'Second sentence follows cleanly.']),
          reply,
          {
            getInsight: () => ({
              insightId: `ego2-turn-${turnIndex}`,
              pivotText: 'different angle here.',
              confidence: 0.9,
              arrivedAt: 1_050,
            }),
            gate: OPEN_GATE,
            turnIndex,
            tracker,
            now: () => 1_000,
            onVisualCue: (cue) => cues.push(cue),
            env: { MID_THOUGHT_PIVOTS: 'on' },
          }
        )
      );
      return cues.length;
    };

    expect(await runTurn(1)).toBe(1);
    expect(await runTurn(3)).toBe(0); // < 4 turns apart
    expect(await runTurn(5)).toBe(1); // 5 - 1 = 4 turns apart
    expect(await runTurn(9)).toBe(0); // max 2/call reached
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioResampler, AudioSource } from '@livekit/rtc-node';

/** The clip track's own log lines (other modules keep the real logger). */
const logged = vi.hoisted(() => [] as Array<{ fields: unknown; msg: unknown }>);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...real,
    createLogger: (bindings: Record<string, unknown>) => {
      if (bindings.module !== 'DirectClipTrack') return real.createLogger(bindings);
      const push = (fields: unknown, msg: unknown) => logged.push({ fields, msg });
      return { debug: push, info: push, warn: push, error: push, child: () => real.safeLog() };
    },
  };
});
import {
  CANCEL_WINDOW_MS,
  clipFrames,
  DIRECT_CAPACITY_MS,
  DIRECT_TRACK_NAME,
  DirectClipTrack,
  reactionSidetrackDirect,
  type ClipWire,
} from '../direct-clip-track.js';

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** 24 kHz clip PCM of `ms` at a constant level. */
const clip = (ms: number, level = 8000): ArrayBuffer =>
  new Int16Array((24000 * ms) / 1000).fill(level).buffer;

const open: DirectClipTrack[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((t) => t.close()));
});

/** A real source that counts the frames pushed into it. */
class CountingSource extends AudioSource {
  frames = 0;
  override async captureFrame(frame: Parameters<AudioSource['captureFrame']>[0]): Promise<void> {
    this.frames++;
    return super.captureFrame(frame);
  }
}

function track(): { t: DirectClipTrack; wires: ClipWire[]; source: CountingSource } {
  const wires: ClipWire[] = [];
  const source = new CountingSource(48000, 1, DIRECT_CAPACITY_MS);
  const t = new DirectClipTrack((w) => wires.push(w), source);
  open.push(t);
  t.start();
  return { t, wires, source };
}

/** Median play()-to-wire over three clips. */
async function clipToWireMs(): Promise<number> {
  const { t, wires } = track();
  await sleep(400);
  for (let i = 0; i < 3; i++) {
    expect(t.play(clip(100), 1, 'Mm')).toBe(true);
    await sleep(300);
  }
  expect(wires).toHaveLength(3);
  const lags = wires.map((w) => w.playToWireMs).sort((a, b) => a - b);
  return lags[1]!;
}

describe('REACTION_SIDETRACK flag', () => {
  it('is off unless REACTION_SIDETRACK=direct', () => {
    expect(reactionSidetrackDirect({})).toBe(false);
    expect(reactionSidetrackDirect({ REACTION_SIDETRACK: 'on' })).toBe(false);
    expect(reactionSidetrackDirect({ REACTION_SIDETRACK: 'direct' })).toBe(true);
  });

  it('names the track so the eval harness counts it as a side track, not the reply voice', () => {
    expect(DIRECT_TRACK_NAME).toMatch(/background/);
  });
});

describe('clipFrames', () => {
  it('turns 24 kHz clip PCM into 10 ms frames at 48 kHz of the same length', () => {
    const frames = clipFrames(clip(500));
    expect(frames.every((f) => f.length === 480)).toBe(true);
    expect(Math.abs(frames.length - 50)).toBeLessThanOrEqual(1);
  });

  it('applies the volume', () => {
    const loud = clipFrames(clip(100, 8000), 1);
    const soft = clipFrames(clip(100, 8000), 0.5);
    const peak = (fs: Int16Array[]) => Math.max(...fs.flatMap((f) => Array.from(f, Math.abs)));
    expect(peak(loud)).toBeGreaterThan(7000);
    expect(Math.abs(peak(soft) - peak(loud) / 2)).toBeLessThan(200);
  });

  it('frees its native resampler', () => {
    const close = vi.spyOn(AudioResampler.prototype, 'close');
    try {
      clipFrames(clip(100));
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });
});

describe('clip to wire (real rtc-node AudioSource)', () => {
  it('a clip reaches the wire in well under 150 ms (mixer path: 640-688 ms)', async () => {
    expect(await clipToWireMs()).toBeLessThan(150);
  }, 10_000);

  it('pushes no frames while idle, only the clip, then goes quiet again', async () => {
    const { t, source } = track();
    await sleep(300);
    expect(source.frames).toBe(0); // was ~30: 10 ms of silence every 10 ms
    t.play(clip(100), 1, 'Mm');
    await sleep(300);
    const clipFramesSent = source.frames;
    expect(clipFramesSent).toBe(clipFrames(clip(100)).length);
    await sleep(300);
    expect(source.frames).toBe(clipFramesSent);
  }, 10_000);

  it('reports pause onset to wire when the caller passes the pause start', async () => {
    const { t, wires } = track();
    await sleep(200);
    expect(t.lastWireMs).toBeNull();
    const pauseStartedAt = Date.now() - 220;
    t.play(clip(100), 1, 'Mm-hmm', pauseStartedAt);
    await sleep(300);
    expect(t.lastWireMs).toBe(wires[0]!.playToWireMs);
    expect(wires[0]!.label).toBe('Mm-hmm');
    expect(wires[0]!.pauseToWireMs).toBeGreaterThanOrEqual(220);
    expect(wires[0]!.pauseToWireMs).toBeLessThan(220 + 150);
  }, 10_000);
});

describe('an event-loop stall in the middle of a clip', () => {
  it('plays out of the queue instead of leaving a gap', async () => {
    const { t } = track();
    await sleep(200);
    t.play(clip(600), 1, 'Mm-hmm');
    await sleep(60); // the clip goes into the source as fast as it takes it
    const before = (t as unknown as { source: AudioSource }).source.queuedDuration;
    const until = Date.now() + 200;
    while (Date.now() < until) {
      // block the event loop, as a busy agent worker does (dev lag ~470 ms p50)
    }
    const after = (t as unknown as { source: AudioSource }).source.queuedDuration;
    expect(before).toBeGreaterThan(300);
    expect(after).toBeGreaterThan(50); // audio still queued: no underrun mid-clip
    expect(t.playing).toBe(true);
  }, 10_000);
});

describe('one clip at a time, and taking one back', () => {
  it('refuses a second clip while the first still plays, then accepts one', async () => {
    const { t } = track();
    expect(t.play(clip(300), 1, 'a')).toBe(true);
    expect(t.playing).toBe(true);
    expect(t.play(clip(300), 1, 'b')).toBe(false);
    await sleep(500);
    expect(t.playing).toBe(false);
    expect(t.play(clip(100), 1, 'c')).toBe(true);
  }, 10_000);

  it('cuts a fresh clip with a short fade', () => {
    const t = new DirectClipTrack(); // not started: nothing sent yet
    open.push(t);
    t.play(clip(500), 1, 'Mm-hmm');
    expect(t.playing).toBe(true);
    expect(t.cancelIfFresh()).toBe(true);
    const left = (t as unknown as { frames: Int16Array[] }).frames;
    expect(left).toHaveLength(2);
    expect(Math.abs(left[1]![479]!)).toBeLessThan(Math.abs(left[0]![0]!));
    expect(Math.abs(left[1]![479]!)).toBeLessThan(200);
  });

  it('keeps a clip that has been playing longer than the window', async () => {
    const t = new DirectClipTrack();
    open.push(t);
    t.play(clip(1000), 1, 'Mm-hmm');
    await sleep(CANCEL_WINDOW_MS + 50);
    expect(t.cancelIfFresh()).toBe(false);
    expect((t as unknown as { frames: Int16Array[] }).frames.length).toBeGreaterThan(50);
  });

  it('cuts from where playout is: the queued part of the clip is dropped', async () => {
    const { t } = track();
    await sleep(200);
    t.play(clip(600), 1, 'Mm-hmm');
    await sleep(100);
    const source = (t as unknown as { source: AudioSource }).source;
    expect(source.queuedDuration).toBeGreaterThan(300);
    expect(t.cancelIfFresh()).toBe(true);
    expect(source.queuedDuration).toBeLessThan(30);
    await sleep(100);
    expect(t.playing).toBe(false);
  }, 10_000);

  it('has nothing to drop when no clip is playing', () => {
    const t = new DirectClipTrack();
    open.push(t);
    expect(t.cancelIfFresh()).toBe(false);
  });

  it('plays nothing after close, and close runs its cleanups once', async () => {
    const { t } = track();
    let cleaned = 0;
    t.onClose(() => cleaned++);
    await t.close();
    await t.close();
    expect(cleaned).toBe(1);
    expect(t.play(clip(100), 1, 'Mm')).toBe(false);
  });
});

describe('BACKCHANNEL_FADE_ON_RESUME: the caller resumes over an older clip', () => {
  interface Internals {
    frames: Int16Array[];
    sent: number;
    clipEndsAt: number;
    current: { playedAt: number };
  }
  const inside = (t: DirectClipTrack) => t as unknown as Internals;
  const faded = () => logged.filter((l) => l.msg === 'CLIP_FADED');
  /** |sample| of frame f (negative counts from the end); NaN when it is missing, so a check fails. */
  const level = (frames: Int16Array[], f: number, i: number) =>
    Math.abs(frames.at(f)?.[i] ?? Number.NaN);

  beforeEach(() => {
    logged.length = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** A clip played `ms` ago on a track that was never started (nothing sent yet). */
  async function lateClip(ms: number): Promise<DirectClipTrack> {
    const t = new DirectClipTrack();
    open.push(t);
    t.play(clip(1000), 1, 'Mm-hmm');
    await sleep(ms);
    return t;
  }

  it('fades a clip 300 ms in (off: it plays on over the caller)', async () => {
    vi.stubEnv('BACKCHANNEL_FADE_ON_RESUME', 'on');
    const t = await lateClip(300);
    expect(t.cancelIfFresh()).toBe(true);
    const left = inside(t).frames;
    expect(left).toHaveLength(2);
    expect(level(left, 1, 479)).toBeLessThan(level(left, 0, 0));
  });

  it('on a live track: drops the queue, ramps to near silence and stops', async () => {
    vi.stubEnv('BACKCHANNEL_FADE_ON_RESUME', 'on');
    const { t, source } = track();
    await sleep(200);
    t.play(clip(1000), 1, 'Mm-hmm');
    await sleep(300);
    expect(source.queuedDuration).toBeGreaterThan(300);
    expect(t.cancelIfFresh()).toBe(true);
    expect(source.queuedDuration).toBeLessThan(30);
    const left = inside(t).frames;
    expect(left).toHaveLength(2); // the 20 ms ramp, nothing after it
    expect(level(left, 1, 479)).toBeLessThan(200);
    await sleep(100);
    expect(t.playing).toBe(false);
  }, 10_000);

  it.each([['off'], [undefined]])('flag %s: keeps the late clip, as before', async (value) => {
    if (value !== undefined) vi.stubEnv('BACKCHANNEL_FADE_ON_RESUME', value);
    const t = await lateClip(300);
    expect(t.cancelIfFresh()).toBe(false);
    expect(inside(t).frames.length).toBeGreaterThan(50);
    expect(faded()).toHaveLength(0);
  });

  it.each([['on'], ['off']])('flag %s: the first-200 ms cut still works, unlogged', (value) => {
    vi.stubEnv('BACKCHANNEL_FADE_ON_RESUME', value);
    const t = new DirectClipTrack();
    open.push(t);
    t.play(clip(500), 1, 'Mm-hmm');
    expect(t.cancelIfFresh()).toBe(true);
    expect(inside(t).frames).toHaveLength(2);
    expect(faded()).toHaveLength(0);
  });

  it('logs one CLIP_FADED with only how far into the clip it was', async () => {
    vi.stubEnv('BACKCHANNEL_FADE_ON_RESUME', 'on');
    const t = await lateClip(300);
    t.cancelIfFresh();
    expect(faded()).toHaveLength(1);
    const fields = (faded()[0]?.fields ?? {}) as Record<string, unknown>;
    expect(Object.keys(fields)).toEqual(['msIntoClip']);
    expect(Number.isInteger(fields.msIntoClip)).toBe(true);
    expect(fields.msIntoClip).toBeGreaterThanOrEqual(250);
    expect(fields.msIntoClip).toBeLessThan(1000);
  });

  describe('the clip end races the resume', () => {
    /** A track whose clip is fully sent, played 300 ms ago, with `queuedMs` left to play. */
    function endingClip(queuedMs: number): DirectClipTrack {
      const source = {
        queuedDuration: queuedMs,
        clearQueue: () => undefined,
        captureFrame: async () => undefined,
        close: async () => undefined,
      } as unknown as AudioSource;
      const t = new DirectClipTrack(undefined, source);
      open.push(t);
      t.play(clip(500), 1, 'Mm-hmm');
      const s = inside(t);
      s.sent = s.frames.length;
      s.clipEndsAt = queuedMs > 0 ? Date.now() + 1000 : Date.now() - 5;
      s.current.playedAt = performance.now() - 300;
      return t;
    }

    it('fades the last queued frame without throwing', () => {
      vi.stubEnv('BACKCHANNEL_FADE_ON_RESUME', 'on');
      const t = endingClip(10);
      expect(() => t.cancelIfFresh()).not.toThrow();
      const left = inside(t).frames;
      expect(left.length).toBeGreaterThan(0);
      expect(left.length).toBeLessThanOrEqual(2);
      expect(level(left, -1, 479)).toBeLessThan(level(left, 0, 0));
      expect(faded()).toHaveLength(1);
    });

    it('a second resume signal neither fades again nor logs again', () => {
      vi.stubEnv('BACKCHANNEL_FADE_ON_RESUME', 'on');
      const t = endingClip(10);
      t.cancelIfFresh();
      const after = inside(t).frames;
      expect(t.cancelIfFresh()).toBe(false);
      expect(inside(t).frames).toBe(after);
      expect(faded()).toHaveLength(1);
    });

    it('a clip that already finished is left alone', () => {
      vi.stubEnv('BACKCHANNEL_FADE_ON_RESUME', 'on');
      const t = endingClip(0);
      expect(t.cancelIfFresh()).toBe(false);
      expect(faded()).toHaveLength(0);
    });
  });
});

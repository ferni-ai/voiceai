/**
 * The audio processor warns once per clipping burst. It warned every 100 frames for the rest of
 * the call after a single clipped frame, so a quiet call filled the logs with clipping warnings.
 */
import { ReadableStream } from 'node:stream/web';
import { AudioFrame } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';

const warns = vi.hoisted(() => [] as Array<{ fields: Record<string, unknown>; msg: string }>);
const noop = vi.hoisted(
  () => new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }) as never
);

vi.mock('@livekit/agents', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  log: () =>
    new Proxy(
      {},
      {
        get: (_t, key) =>
          key === 'warn'
            ? (fields: Record<string, unknown>, msg: string) => warns.push({ fields, msg })
            : () => undefined,
      }
    ),
}));
vi.mock('../../../config/feature-flags.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isExperimentalEnabled: (k: string) => k === 'preSTTAudioProcessing',
}));
vi.mock('../../../speech/audio-prosody.js', () => ({
  getSessionAudioProsodyAnalyzer: () => noop,
  getRealTimeAnalyzer: () => noop,
}));

import { processAudioStream } from '../audio-processor.js';

const RATE = 16_000;
const FRAME = 320;
const clipped = (): AudioFrame =>
  new AudioFrame(
    Int16Array.from({ length: FRAME }, (_, i) => (i % 2 ? 32767 : -32768)),
    RATE,
    1,
    FRAME
  );
const silent = (): AudioFrame => new AudioFrame(new Int16Array(FRAME), RATE, 1, FRAME);

/** One silent frame starts the analysis; the rest are fed once it is ready. */
async function call(sessionId: string, frames: AudioFrame[]): Promise<number> {
  return (await clipWarnings(sessionId, frames)).length;
}

/** The clipping warnings one call logged, with their fields. */
async function clipWarnings(sessionId: string, frames: AudioFrame[]) {
  let i = 0;
  const stream = new ReadableStream<AudioFrame>({
    async pull(c) {
      if (i === 1) {
        await new Promise<void>((r) => {
          setTimeout(r, 50);
        });
      }
      if (i === 0) c.enqueue(silent());
      else if (i <= frames.length) c.enqueue(frames[i - 1]);
      else c.close();
      i++;
    },
  });
  await processAudioStream(stream as never, {
    sessionId,
    userId: 'ApClipWarnUser7xQ2pLk9Vb4Hc8Z',
    sendDataMessage: async () => undefined,
  });
  return warns.filter((w) => w.msg.includes('Audio clipping detected'));
}

afterEach(() => {
  warns.length = 0;
});

describe('audio processor clipping warnings', () => {
  it('one clipped frame followed by silence: at most one warning', async () => {
    expect(
      await call('apc-one', [clipped(), ...Array.from({ length: 1000 }, silent)])
    ).toBeLessThanOrEqual(1);
  });

  it('a sustained clipping burst is warned, once, with the window\u2019s clipped-frame count', async () => {
    const warned = await clipWarnings('apc-burst', Array.from({ length: 400 }, clipped));
    expect(warned).toHaveLength(1);
    // The silent frame only starts the analysis, so the first full window is 100 clipped frames.
    expect(warned[0].fields).toEqual({ sessionId: 'apc-burst', clippedFrames: 100 });
  });

  it('no more warnings after the burst ends', async () => {
    const frames = [
      ...Array.from({ length: 300 }, clipped),
      ...Array.from({ length: 1000 }, silent),
    ];
    expect(await call('apc-after', frames)).toBe(1);
  });
});

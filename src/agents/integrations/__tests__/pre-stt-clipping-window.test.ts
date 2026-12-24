/**
 * Clipping is judged per window of frames. It was a call-long counter, so one full-scale frame
 * early in a call flagged every later frame as clipping, and the audio processor warned every
 * 100 frames for the rest of the call, mostly over silence.
 */
import { AudioFrame } from '@livekit/rtc-node';
import { afterEach, describe, expect, it } from 'vitest';
import {
  initializePreSTTIntegration,
  type PreSTTIntegrationResult,
} from '../pre-stt-audio-integration.js';

const RATE = 16_000;
const FRAME = 320; // 20 ms

const clipped = (): AudioFrame =>
  new AudioFrame(
    Int16Array.from({ length: FRAME }, (_, i) => (i % 2 ? 32767 : -32768)),
    RATE,
    1,
    FRAME
  );
const silent = (): AudioFrame => new AudioFrame(new Int16Array(FRAME), RATE, 1, FRAME);

let open: PreSTTIntegrationResult | null = null;
afterEach(() => {
  open?.cleanup();
  open = null;
});

/** Feeds frames and returns, per frame, whether a burst started and whether clipping is flagged. */
async function run(frames: AudioFrame[], sessionId: string) {
  const integration = await initializePreSTTIntegration({ sessionId });
  open = integration;
  return frames.map((f) => {
    const a = integration.processFrame(f);
    return { started: a?.clippingBurstStarted === true, flagged: a?.clippingDetected === true };
  });
}

const count = (rows: Array<{ started: boolean }>): number => rows.filter((r) => r.started).length;

describe('pre-STT clipping, judged per window', () => {
  it('one clipped frame followed by silence starts no burst and is not flagged later', async () => {
    const rows = await run([clipped(), ...Array.from({ length: 1000 }, silent)], 'clip-one');
    expect(count(rows)).toBeLessThanOrEqual(1);
    expect(rows.slice(200).some((r) => r.flagged)).toBe(false);
  });

  it('a sustained clipping burst starts exactly one burst and is flagged', async () => {
    const rows = await run(
      [...Array.from({ length: 100 }, silent), ...Array.from({ length: 300 }, clipped)],
      'clip-burst'
    );
    expect(count(rows)).toBe(1);
    expect(rows[rows.length - 1].flagged).toBe(true);
  });

  it('after the burst ends there are no more burst starts and the flag clears', async () => {
    const rows = await run(
      [...Array.from({ length: 300 }, clipped), ...Array.from({ length: 1000 }, silent)],
      'clip-after'
    );
    expect(count(rows.slice(300))).toBe(0);
    expect(rows.slice(500).some((r) => r.flagged)).toBe(false);
  });

  it('an occasional clipped frame (2% of frames) is not a burst', async () => {
    const frames = Array.from({ length: 1000 }, (_, k) => (k % 50 === 0 ? clipped() : silent()));
    expect(count(await run(frames, 'clip-scattered'))).toBe(0);
  });

  it('a second burst after a clean window is warned again', async () => {
    const rows = await run(
      [
        ...Array.from({ length: 200 }, clipped),
        ...Array.from({ length: 300 }, silent),
        ...Array.from({ length: 200 }, clipped),
      ],
      'clip-twice'
    );
    expect(count(rows)).toBe(2);
  });
});

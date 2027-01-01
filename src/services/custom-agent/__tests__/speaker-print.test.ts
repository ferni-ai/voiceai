/**
 * Speaker prints of browser recordings: decoded by the real ffmpeg (skipped where it
 * isn't installed; the UI server image installs it), embedded by the speaker model,
 * which is stubbed here to see the samples it is handed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { extractSpeakerEmbedding } = vi.hoisted(() => ({ extractSpeakerEmbedding: vi.fn() }));
vi.mock('../../voice-memory-enhanced.js', () => ({ extractSpeakerEmbedding }));

const { speakerPrintOf } = await import('../speaker-print.js');

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

/** `seconds` of a 440 Hz tone (or silence) at 48 kHz stereo, encoded by ffmpeg as `format`. */
function tone(
  seconds: number,
  format: 'webm' | 'wav',
  level: 'loud' | 'quiet' | 'silent' = 'loud'
): Buffer {
  const codec = format === 'webm' ? ['-c:a', 'libopus'] : [];
  const sine = `sine=frequency=440:sample_rate=48000:duration=${seconds}`;
  const source =
    level === 'silent'
      ? `anullsrc=r=48000:cl=stereo:d=${seconds}`
      : level === 'quiet'
        ? `${sine},volume=0.05` // about -47 dBFS: a voice far from the microphone
        : sine;
  return execFileSync(
    'ffmpeg',
    [
      ...['-loglevel', 'error', '-f', 'lavfi'],
      ...['-i', source],
      ...['-ac', '2', ...codec, '-f', format, 'pipe:1'],
    ],
    { maxBuffer: 64 * 1024 * 1024 }
  );
}

/** The samples the model was handed on its last call. */
const embedded = (): Float32Array => extractSpeakerEmbedding.mock.calls.at(-1)?.[0] as Float32Array;

beforeEach(() => {
  extractSpeakerEmbedding.mockReset();
  extractSpeakerEmbedding.mockResolvedValue({
    vector: new Float32Array([0.6, 0.8]),
    method: 'neural',
    confidence: 0.95,
    timestamp: new Date(),
  });
});

describe.skipIf(!hasFfmpeg)('speakerPrintOf', () => {
  it('embeds a webm/opus recording as 16 kHz mono samples', async () => {
    const print = await speakerPrintOf(tone(2, 'webm'));
    expect(print?.method).toBe('neural');
    expect(print?.vector[0]).toBeCloseTo(0.6);
    expect(print?.vector[1]).toBeCloseTo(0.8);
    const samples = embedded();
    expect(samples.length).toBeGreaterThan(16_000 * 1.9);
    expect(samples.length).toBeLessThan(16_000 * 2.1);
    expect(Math.max(...samples.slice(4000, 8000))).toBeGreaterThan(0.1); // lavfi sine: 1/8 scale
  });

  it('embeds only the first 30 seconds', async () => {
    await speakerPrintOf(tone(35, 'wav'));
    expect(embedded().length).toBe(16_000 * 30);
  });

  it('resolves null, never rejects, for audio it cannot read or a model that throws', async () => {
    await expect(speakerPrintOf(Buffer.from('not audio at all'))).resolves.toBeNull();
    expect(extractSpeakerEmbedding).not.toHaveBeenCalled();
    extractSpeakerEmbedding.mockRejectedValueOnce(new Error('model gone'));
    await expect(speakerPrintOf(tone(1, 'wav'))).resolves.toBeNull();
  });
});

describe.skipIf(!hasFfmpeg)('decoding under load', () => {
  it('runs two prints at once, queues eight, and turns the rest away as busy', async () => {
    const audio = tone(1, 'wav');
    const prints = await Promise.all(Array.from({ length: 11 }, () => speakerPrintOf(audio)));
    expect(prints.filter((p) => p?.method === 'neural')).toHaveLength(10);
    expect(prints.filter((p) => p === null)).toHaveLength(1);
  });
});

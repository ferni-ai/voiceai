/**
 * Speaker prints of browser recordings: decoded by the real ffmpeg (skipped where it
 * isn't installed; the UI server image installs it), embedded by the speaker model,
 * which is stubbed here to see the samples it is handed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { extractSpeakerEmbedding } = vi.hoisted(() => ({ extractSpeakerEmbedding: vi.fn() }));
vi.mock('../../voice-memory-enhanced.js', () => ({ extractSpeakerEmbedding }));

const { samplePrintsOf, speakerPrintOf } = await import('../speaker-print.js');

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

describe.skipIf(!hasFfmpeg)('samplePrintsOf', () => {
  const lengths = (): number[] =>
    extractSpeakerEmbedding.mock.calls.map((call) => (call[0] as Float32Array).length);

  it('prints every 10-second window, so no part of the sample goes unchecked', async () => {
    const prints = await samplePrintsOf(tone(25, 'wav'));
    expect(prints).toHaveLength(3);
    expect(lengths()).toEqual([160_000, 160_000, 80_000]);
  });

  it('folds a tail too short to print into the window before it', async () => {
    await samplePrintsOf(tone(21, 'wav'));
    expect(lengths()).toEqual([160_000, 176_000]);
  });

  it('gives no prints for a silent sample or one longer than 3 minutes', async () => {
    await expect(samplePrintsOf(tone(12, 'wav', 'silent'))).resolves.toBeNull();
    await expect(samplePrintsOf(tone(185, 'wav'))).resolves.toBeNull();
    expect(extractSpeakerEmbedding).not.toHaveBeenCalled();
  });

  it('checks a quiet voice too: the whole file is cloned, however quiet a part of it', async () => {
    const prints = await samplePrintsOf(tone(15, 'wav', 'quiet'));
    expect(prints).toHaveLength(2);
  });

  it('gives no prints for a file with a second audio track, which would be cloned unchecked', async () => {
    const twoTracks = execFileSync(
      'ffmpeg',
      [
        ...['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12'],
        ...['-f', 'lavfi', '-i', 'sine=frequency=880:duration=12'],
        ...['-map', '0', '-map', '1', '-c:a', 'pcm_s16le', '-f', 'matroska', 'pipe:1'],
      ],
      { maxBuffer: 64 * 1024 * 1024 }
    );
    await expect(samplePrintsOf(twoTracks)).resolves.toBeNull();
    expect(extractSpeakerEmbedding).not.toHaveBeenCalled();
  });

  it('gives no prints when any window cannot be embedded', async () => {
    extractSpeakerEmbedding.mockResolvedValueOnce({
      vector: new Float32Array([0.6, 0.8]),
      method: 'neural',
      confidence: 0.95,
      timestamp: new Date(),
    });
    extractSpeakerEmbedding.mockResolvedValueOnce(null);
    await expect(samplePrintsOf(tone(25, 'wav'))).resolves.toBeNull();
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

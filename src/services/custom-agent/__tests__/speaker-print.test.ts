/**
 * Decoding browser recordings for speaker prints, with the real ffmpeg (skipped where
 * it isn't installed; the UI server image installs it).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { decodeToMono16k, speakerPrintOf } from '../speaker-print.js';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

/** `seconds` of a 440 Hz tone at 48 kHz stereo, encoded by ffmpeg as `format`. */
function tone(seconds: number, format: 'webm' | 'wav'): Buffer {
  const codec = format === 'webm' ? ['-c:a', 'libopus'] : [];
  return execFileSync(
    'ffmpeg',
    [
      ...['-loglevel', 'error', '-f', 'lavfi'],
      ...['-i', `sine=frequency=440:sample_rate=48000:duration=${seconds}`],
      ...['-ac', '2', ...codec, '-f', format, 'pipe:1'],
    ],
    { maxBuffer: 64 * 1024 * 1024 }
  );
}

describe.skipIf(!hasFfmpeg)('decodeToMono16k', () => {
  it('decodes a webm/opus recording to 16 kHz mono samples', async () => {
    const samples = await decodeToMono16k(tone(2, 'webm'));
    expect(samples).not.toBeNull();
    expect(samples!.length).toBeGreaterThan(16_000 * 1.9);
    expect(samples!.length).toBeLessThan(16_000 * 2.1);
    expect(Math.max(...samples!.slice(4000, 8000))).toBeGreaterThan(0.1); // lavfi's sine is at 1/8 full scale;
  });

  it('keeps only the first 30 seconds', async () => {
    const samples = await decodeToMono16k(tone(35, 'wav'));
    expect(samples!.length).toBe(16_000 * 30);
  });

  it('gives null for audio it cannot read, and for a missing ffmpeg', async () => {
    expect(await decodeToMono16k(Buffer.from('not audio at all'))).toBeNull();
    expect(await decodeToMono16k(tone(1, 'wav'), 'ffmpeg-not-installed')).toBeNull();
  });
});

describe('speakerPrintOf', () => {
  it('resolves null, never rejects, for audio that cannot be printed', async () => {
    await expect(speakerPrintOf(Buffer.from('not audio at all'))).resolves.toBeNull();
  });
});
